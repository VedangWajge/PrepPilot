import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ApplicationList, ApplicationSummary, SystemStatus } from "../../api/types";
import { ApplicationsPage } from "./ApplicationsPage";

function app(over: Partial<ApplicationSummary> = {}): ApplicationSummary {
  return {
    id: "a1",
    company: "Acme",
    role: "Backend Engineer",
    location: "Pune",
    work_mode: null,
    source: null,
    job_link: null,
    applied_on: "2026-12-01",
    status: "Applied",
    resume_label: null,
    next_followup_on: null,
    followup_due_on: null,
    reply_received: false,
    last_communication_on: null,
    salary: null,
    needs_review: false,
    review_reason: null,
    updated_at: "2026-12-01T09:00:00Z",
    removed_from_sheet_at: null,
    pending_suggestions: 0,
    ...over,
  };
}

const STATUS: SystemStatus = {
  app_version: "0.1.0",
  google: { connected: true, account: "me", client_configured: true },
  sync: {
    ready: true,
    not_ready_reason: null,
    last_run: {
      id: "r1",
      started_at: new Date(Date.now() - 3 * 3_600_000).toISOString(),
      finished_at: new Date(Date.now() - 3 * 3_600_000).toISOString(),
      rows_seen: 5,
      created: 0,
      updated: 0,
      conflicts: [],
      error: null,
    },
  },
};

interface Backend {
  list: (query: URLSearchParams) => ApplicationList | Response;
  /** How many Ghosted applications exist (the count request asks for one row of them). */
  ghosted?: number;
  status?: SystemStatus;
  sync?: () => unknown;
}

const calls: string[] = [];

function backend(b: Backend) {
  const meta = document.createElement("meta");
  meta.name = "preppilot-token";
  meta.content = "tok";
  document.head.append(meta);
  calls.length = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: { method?: string }) => {
      calls.push(`${init?.method ?? "GET"} ${url}`);
      const [path, qs = ""] = url.split("?");
      if (path === "/api/applications") {
        const asked = new URLSearchParams(qs);
        if (asked.get("limit") === "1") return { ok: true, json: async () => ({ total: b.ghosted ?? 0, items: [] }) };
        const out = b.list(new URLSearchParams(qs));
        return out instanceof Response ? out : { ok: true, json: async () => out };
      }
      if (path === "/api/system/status") return { ok: true, json: async () => b.status ?? STATUS };
      if (path === "/api/sync/sheet") return { ok: true, json: async () => b.sync?.() ?? { created: 2, updated: 1 } };
      throw new Error(`unexpected ${url}`);
    }),
  );
}

function Where() {
  const l = useLocation();
  return <output data-testid="where">{l.pathname + l.search}</output>;
}

function renderPage(path = "/applications") {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <ApplicationsPage />
        <Where />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

// The Ghosted count (limit=1) is a separate request and is not one of the list requests.
const listCalls = () => calls.filter((c) => c.startsWith("GET /api/applications?") && !c.includes("limit=1&") && !c.endsWith("limit=1"));
const lastQuery = () => new URLSearchParams(listCalls().at(-1)!.split("?")[1]);

// The toolbar's Status menu button (the table also has a "Status" column header button).
const statusMenu = () => screen.getAllByRole("button", { name: /^Status/ }).find((b) => b.hasAttribute("aria-expanded"))!;

beforeEach(() => {
  calls.length = 0;
});

describe("the applications table", () => {
  it("shows each application with formatted dates and a neutral status badge", async () => {
    backend({
      list: () => ({
        total: 2,
        items: [
          app({ next_followup_on: "2026-12-20", followup_due_on: "2026-12-20", status: "Technical Interview" }),
          app({ id: "a2", company: "Globex", role: null, status: null, location: null, applied_on: null }),
        ],
      }),
    });
    renderPage();
    const table = await screen.findByRole("table");
    const rows = within(table).getAllByRole("row");
    expect(rows).toHaveLength(3); // header and two
    const acme = within(rows[1]);
    expect(acme.getByRole("rowheader")).toHaveTextContent("Acme");
    expect(acme.getByText("Backend Engineer")).toBeInTheDocument();
    expect(acme.getByText("Technical Interview")).toBeInTheDocument();
    expect(acme.getByText("1 Dec 2026")).toBeInTheDocument();
    expect(acme.getByText("20 Dec 2026")).toBeInTheDocument();
    const globex = within(rows[2]);
    expect(globex.getByText("No job title")).toBeInTheDocument();
    expect(globex.getByText("No status")).toBeInTheDocument();
    expect(screen.getByText("2 applications")).toBeInTheDocument();
  });

  it("shows Needs review with an icon, its reason and the waiting Sheet changes", async () => {
    backend({
      list: () => ({
        total: 2,
        items: [
          app({ needs_review: true, review_reason: "Possible duplicate of Acme, SDE", pending_suggestions: 2 }),
          app({ id: "a2", company: "Globex", removed_from_sheet_at: "2026-12-10T00:00:00Z", pending_suggestions: 1 }),
        ],
      }),
    });
    renderPage();
    await screen.findByRole("table");
    expect(screen.getAllByText("Needs review")).toHaveLength(1); // a chip with a label, not colour alone
    expect(screen.getByText("Possible duplicate of Acme, SDE")).toBeInTheDocument();
    expect(screen.getByText("2 Sheet changes waiting")).toBeInTheDocument();
    expect(screen.getByText("1 Sheet change waiting")).toBeInTheDocument();
    expect(screen.getByText("Removed from the Sheet")).toBeInTheDocument();
  });

  it("says how many it is showing when there are more than were loaded", async () => {
    backend({ list: () => ({ total: 1500, items: [app()] }) });
    renderPage();
    expect(await screen.findByText("Showing 1 of 1500 applications")).toBeInTheDocument();
  });

  it("has a labelled, keyboard-scrollable region and a caption", async () => {
    backend({ list: () => ({ total: 1, items: [app()] }) });
    renderPage();
    const region = await screen.findByRole("region", { name: "Applications table" });
    expect(region).toHaveAttribute("tabindex", "0");
    expect(screen.getByRole("table", { name: /Applications/ })).toBeInTheDocument();
  });
});

describe("states", () => {
  it("shows skeleton rows, not a spinner, while loading", async () => {
    backend({ list: () => new Response(null) }); // replaced below
    vi.stubGlobal("fetch", vi.fn(() => new Promise(() => {})));
    renderPage();
    expect(await screen.findByText("Loading applications")).toBeInTheDocument();
    expect(document.querySelector('[aria-busy="true"]')).not.toBeNull();
  });

  it("explains an empty list and what to do", async () => {
    backend({ list: () => ({ total: 0, items: [] }) });
    renderPage();
    expect(await screen.findByText(/No applications yet/)).toBeInTheDocument();
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("says nothing matches the filters and offers to clear them", async () => {
    backend({ list: (q) => (q.has("q") ? { total: 0, items: [] } : { total: 1, items: [app()] }) });
    renderPage("/applications?q=zzz");
    expect(await screen.findByText("No applications match these filters")).toBeInTheDocument();
    await userEvent.click(screen.getAllByRole("button", { name: "Clear filters" })[1]);
    expect(await screen.findByRole("table")).toBeInTheDocument();
    expect(screen.getByTestId("where")).toHaveTextContent("/applications");
    expect(screen.getByTestId("where").textContent).not.toContain("q=");
  });

  it("names the failure, says nothing was changed, and retries", async () => {
    let fail = true;
    backend({
      list: () =>
        fail
          ? new Response(JSON.stringify({ title: "Server Error", detail: "The database is locked." }), { status: 500 })
          : { total: 1, items: [app()] },
    });
    renderPage();
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Couldn't load applications");
    expect(alert).toHaveTextContent("The database is locked.");
    expect(alert).toHaveTextContent("Nothing was changed.");
    fail = false;
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("table")).toBeInTheDocument();
  });
});

describe("sorting", () => {
  it("starts newest applied first and marks that column", async () => {
    backend({ list: () => ({ total: 1, items: [app()] }) });
    renderPage();
    await screen.findByRole("table");
    expect(lastQuery().get("sort")).toBe("-applied_on");
    expect(screen.getByRole("columnheader", { name: /Applied/ })).toHaveAttribute("aria-sort", "descending");
    expect(screen.getByRole("columnheader", { name: /Company/ })).toHaveAttribute("aria-sort", "none");
  });

  it("sorts by a column, then flips it", async () => {
    backend({ list: () => ({ total: 1, items: [app()] }) });
    renderPage();
    await screen.findByRole("table");
    await userEvent.click(screen.getByRole("button", { name: "Company" }));
    await waitFor(() => expect(lastQuery().get("sort")).toBe("company"));
    expect(screen.getByRole("columnheader", { name: /Company/ })).toHaveAttribute("aria-sort", "ascending");
    await userEvent.click(screen.getByRole("button", { name: /Company/ }));
    await waitFor(() => expect(lastQuery().get("sort")).toBe("-company"));
    expect(screen.getByRole("columnheader", { name: /Company/ })).toHaveAttribute("aria-sort", "descending");
    expect(screen.getByTestId("where")).toHaveTextContent("sort=-company");
  });
});

describe("filters", () => {
  it("filters by status from the Status menu and keeps the choice in the address", async () => {
    backend({ list: () => ({ total: 1, items: [app()] }) });
    renderPage();
    await screen.findByRole("table");
    const button = statusMenu();
    expect(button).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(button);
    const menu = screen.getByRole("group", { name: "Filter by status" });
    expect(within(menu).getAllByRole("checkbox")).toHaveLength(14);
    await userEvent.click(within(menu).getByRole("checkbox", { name: "Offer" }));
    await userEvent.click(within(menu).getByRole("checkbox", { name: "Applied" }));
    await waitFor(() => expect(lastQuery().getAll("status")).toEqual(["Offer", "Applied"]));
    expect(within(menu).getByRole("checkbox", { name: "Offer" })).toBeChecked();
    expect(screen.getByTestId("where").textContent).toContain("status=Offer&status=Applied");
    expect(screen.getByRole("button", { name: /Status.*2 selected/ })).toBeInTheDocument();
    await userEvent.click(within(menu).getByRole("checkbox", { name: "Offer" }));
    await waitFor(() => expect(lastQuery().getAll("status")).toEqual(["Applied"]));
  });

  it("closes the Status menu with Esc, returning focus to its button, and with a click outside", async () => {
    backend({ list: () => ({ total: 1, items: [app()] }) });
    renderPage();
    await screen.findByRole("table");
    const button = statusMenu();
    await userEvent.click(button);
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("group", { name: "Filter by status" })).toBeNull();
    expect(button).toHaveFocus();
    await userEvent.click(button);
    await userEvent.click(screen.getByRole("heading", { name: "Applications" }));
    expect(screen.queryByRole("group", { name: "Filter by status" })).toBeNull();
  });

  it("lists the chosen statuses, each removable, and clears them all", async () => {
    backend({ list: () => ({ total: 1, items: [app()] }) });
    renderPage("/applications?status=Offer&status=Applied");
    await screen.findByRole("table");
    const active = screen.getByRole("list", { name: "Active status filters" });
    expect(within(active).getAllByRole("listitem")).toHaveLength(2);
    await userEvent.click(within(active).getByRole("button", { name: "Remove the Offer filter" }));
    await waitFor(() => expect(lastQuery().getAll("status")).toEqual(["Applied"]));
    await userEvent.click(statusMenu());
    await userEvent.click(screen.getByRole("button", { name: "Clear statuses" }));
    await waitFor(() => expect(lastQuery().getAll("status")).toEqual([]));
  });

  it("keeps the rows on screen while a new filter loads", async () => {
    backend({ list: () => ({ total: 1, items: [app()] }) });
    const real = globalThis.fetch;
    renderPage();
    await screen.findByRole("table");
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string, init?: object) =>
        url.includes("status=Offer") ? new Promise(() => {}) : (real as typeof fetch)(url, init),
      ),
    );
    await userEvent.click(statusMenu());
    await userEvent.click(screen.getByRole("checkbox", { name: "Offer" }));
    await waitFor(() => expect(screen.getByTestId("where").textContent).toContain("status=Offer"));
    expect(screen.getByRole("table")).toBeInTheDocument();
    expect(screen.queryByText("Loading applications")).toBeNull();
  });

  it("starts from the filters in the address", async () => {
    backend({ list: () => ({ total: 1, items: [app()] }) });
    renderPage("/applications?status=Rejected&review=1&q=acme&sort=company");
    await screen.findByRole("table");
    const q = lastQuery();
    expect([q.getAll("status"), q.get("needs_review"), q.get("q"), q.get("sort")]).toEqual([
      ["Rejected"],
      "true",
      "acme",
      "company",
    ]);
    expect(screen.getByRole("searchbox")).toHaveValue("acme");
    expect(screen.getByRole("button", { name: "Needs review only" })).toHaveAttribute("aria-pressed", "true");
  });

  it("filters to the ones that need review", async () => {
    backend({ list: () => ({ total: 1, items: [app()] }) });
    renderPage();
    await screen.findByRole("table");
    await userEvent.click(screen.getByRole("button", { name: "Needs review only" }));
    await waitFor(() => expect(lastQuery().get("needs_review")).toBe("true"));
  });

  it("searches once typing pauses, not on every key", async () => {
    backend({ list: () => ({ total: 1, items: [app()] }) });
    renderPage();
    await screen.findByRole("table");
    const before = listCalls().length;
    await userEvent.type(screen.getByRole("searchbox"), "acm");
    await waitFor(() => expect(lastQuery().get("q")).toBe("acm"));
    expect(listCalls().length).toBe(before + 1);
  });

  it("ignores unknown statuses in the address", async () => {
    backend({ list: () => ({ total: 1, items: [app()] }) });
    renderPage("/applications?status=Hired");
    await screen.findByRole("table");
    expect(lastQuery().getAll("status")).toEqual([]);
  });
});

describe("the sync line", () => {
  it("says when it last synced", async () => {
    backend({ list: () => ({ total: 1, items: [app()] }) });
    renderPage();
    expect(await screen.findByText(/Synced 3 h ago/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sync now" })).toBeEnabled();
  });

  it("syncs, announces the result and reloads the list", async () => {
    backend({ list: () => ({ total: 1, items: [app()] }) });
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: "Sync now" }));
    expect(await screen.findByText(/Sync finished: 2 new, 1 changed/)).toBeInTheDocument();
    expect(calls).toContain("POST /api/sync/sheet");
    await waitFor(() => expect(listCalls().length).toBeGreaterThan(1));
  });

  it("cannot sync until Google and the Sheet are set up, and says why", async () => {
    backend({
      list: () => ({ total: 0, items: [] }),
      status: { ...STATUS, sync: { ready: false, not_ready_reason: "Google isn't connected.", last_run: null } },
    });
    renderPage();
    expect(await screen.findByText(/Not synced yet/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sync now" })).toBeDisabled();
    expect(screen.getByText(/Google isn't connected\./)).toBeInTheDocument();
  });

  it("shows a failed last sync", async () => {
    backend({
      list: () => ({ total: 0, items: [] }),
      status: { ...STATUS, sync: { ...STATUS.sync, last_run: { ...STATUS.sync.last_run!, error: "quota exceeded" } } },
    });
    renderPage();
    expect(await screen.findByText(/The last sync failed: quota exceeded/)).toBeInTheDocument();
  });
  it("shows the follow-up date that decides, and a Reply received chip when one is waiting", async () => {
    backend({
      list: () => ({
        total: 2,
        items: [
          app({ followup_due_on: "2026-12-22", next_followup_on: "2026-11-15" }),
          app({ id: "a2", company: "Globex", followup_due_on: "2026-12-24", reply_received: true }),
        ],
      }),
    });
    renderPage();
    const rows = within(await screen.findByRole("table")).getAllByRole("row");
    expect(within(rows[1]).getByText("22 Dec 2026")).toBeInTheDocument();
    expect(within(rows[1]).queryByText("15 Nov 2026")).not.toBeInTheDocument();
    expect(within(rows[1]).queryByText("Reply received")).not.toBeInTheDocument();
    expect(within(rows[2]).getByText("Reply received")).toBeInTheDocument();
  });
describe("Ghosted applications", () => {
  it("are left out by default, and the count line and the toggle say how many are hidden", async () => {
    backend({ ghosted: 108, list: () => ({ total: 2, items: [app(), app({ id: "a2", company: "Globex" })] }) });
    renderPage();
    expect(await screen.findByText(/2 applications, 108 Ghosted hidden/)).toBeInTheDocument();
    expect(lastQuery().getAll("exclude_status")).toEqual(["Ghosted"]);
    expect(screen.getByRole("button", { name: "Show Ghosted (108)" })).toHaveAttribute("aria-pressed", "false");
  });

  it("show when the toggle is on, and the choice is kept in the address", async () => {
    backend({ ghosted: 108, list: () => ({ total: 2, items: [app(), app({ id: "a2", company: "Globex" })] }) });
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: "Show Ghosted (108)" }));
    await waitFor(() => expect(screen.getByTestId("where")).toHaveTextContent("ghosted=1"));
    await waitFor(() => expect(lastQuery().has("exclude_status")).toBe(false));
    expect(screen.getByRole("button", { name: "Ghosted shown (108)" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByText(/Ghosted hidden/)).not.toBeInTheDocument();
  });

  it("show when picked in the status filter, with no toggle to confuse it", async () => {
    backend({ ghosted: 108, list: () => ({ total: 1, items: [app({ status: "Ghosted" })] }) });
    renderPage("/applications?status=Ghosted");
    await screen.findByRole("table");
    expect(lastQuery().getAll("status")).toEqual(["Ghosted"]);
    expect(lastQuery().has("exclude_status")).toBe(false);
    expect(screen.queryByRole("button", { name: /Show Ghosted/ })).not.toBeInTheDocument();
  });

  it("say nothing when none are hidden", async () => {
    backend({ ghosted: 0, list: () => ({ total: 1, items: [app()] }) });
    renderPage();
    expect(await screen.findByText("1 application")).toBeInTheDocument();
    expect(screen.queryByText(/hidden/)).not.toBeInTheDocument();
  });
});
});
