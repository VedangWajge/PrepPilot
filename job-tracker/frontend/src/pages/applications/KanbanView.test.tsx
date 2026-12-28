import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ApplicationSummary } from "../../api/types";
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

interface Sent {
  method: string;
  path: string;
  body: Record<string, unknown> | undefined;
}
let sent: Sent[];
let items: ApplicationSummary[];
let statusReply: { status: number; body: Record<string, unknown> } | null;

function setUp(list: ApplicationSummary[]) {
  items = list;
  sent = [];
  statusReply = null;
  const meta = document.createElement("meta");
  meta.name = "preppilot-token";
  meta.content = "tok";
  document.head.append(meta);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: { method?: string; body?: string }) => {
      const method = init?.method ?? "GET";
      const path = url.split("?")[0];
      if (path === "/api/applications") return { ok: true, json: async () => ({ total: items.length, items }) };
      if (path === "/api/system/status") {
        return {
          ok: true,
          json: async () => ({
            app_version: "0.1.0",
            google: { connected: true, account: "me", client_configured: true },
            sync: { ready: true, not_ready_reason: null, last_run: null },
          }),
        };
      }
      if (method === "GET") {
        const found = items.find((i) => path.endsWith(`/${i.id}`));
        return { ok: true, json: async () => ({ ...found, legacy_contact: null, sheet_notes: null, notes_long: null, job_description: null, sheet_synced_at: null, created_at: "2026-12-01T09:00:00Z", suggestions: [], activity: [], contacts: [], communications: [], followups: [], followup_interval_days: null }) };
      }
      sent.push({ method, path, body: init?.body ? JSON.parse(init.body) : undefined });
      if (statusReply) return { ok: false, status: statusReply.status, json: async () => statusReply!.body };
      const id = path.split("/")[3];
      const value = (JSON.parse(init!.body!) as { value: string }).value;
      items = items.map((i) => (i.id === id ? { ...i, status: value } : i));
      return { ok: true, json: async () => items.find((i) => i.id === id) };
    }),
  );
}

function Where() {
  const l = useLocation();
  return <output data-testid="where">{l.pathname + l.search}</output>;
}

function renderPage(path = "/applications?view=kanban") {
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

const column = (name: string) => screen.getByRole("group", { name: new RegExp(`^${name} \\d+$`) });

// The toolbar's Status menu button (the table also has a "Status" column header button).
const statusMenu = () => screen.getAllByRole("button", { name: /^Status/ }).find((b) => b.hasAttribute("aria-expanded"))!;

beforeEach(() => {
  sent = [];
});

describe("the Kanban view", () => {
  it("shows the 15 columns in the spec order with a count on each", async () => {
    setUp([app(), app({ id: "a2", company: "Globex", status: "Offer" }), app({ id: "a3", company: "Initech" })]);
    renderPage();
    await screen.findByRole("region", { name: "Kanban board" });
    const headings = screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent);
    expect(headings).toHaveLength(15);
    expect(headings[0]).toBe("Wishlist 0");
    expect(headings[1]).toBe("Applied 2");
    expect(headings[10]).toBe("Offer 1");
    expect(headings[14]).toBe("Ghosted 0");
    expect(within(column("Applied")).getByRole("button", { name: "Acme" })).toBeInTheDocument();
    expect(within(column("Applied")).getByRole("button", { name: "Initech" })).toBeInTheDocument();
  });

  it("collapses empty columns and shows them with the toggle", async () => {
    setUp([app()]);
    const user = userEvent.setup();
    renderPage();
    await screen.findByRole("region", { name: "Kanban board" });
    expect(within(column("Wishlist")).queryByRole("list")).not.toBeInTheDocument();
    expect(within(column("Applied")).getByRole("list")).toBeInTheDocument();
    await user.click(screen.getByLabelText("Show empty columns"));
    expect(within(column("Wishlist")).getByRole("list")).toBeInTheDocument();
  });

  it("puts applications with no status in their own first column", async () => {
    setUp([app({ status: null })]);
    renderPage();
    await screen.findByRole("region", { name: "Kanban board" });
    expect(screen.getAllByRole("heading", { level: 3 })[0]).toHaveTextContent("No status 1");
  });

  it("shows the review chip on a card", async () => {
    setUp([app({ needs_review: true, review_reason: "Possible duplicate" })]);
    renderPage();
    expect(await screen.findByText("Needs review")).toBeInTheDocument();
  });

  it("opens the panel from a card, with the application in the address", async () => {
    setUp([app()]);
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole("button", { name: "Acme" }));
    expect(await screen.findByRole("dialog", { name: "Acme" })).toBeInTheDocument();
    expect(screen.getByTestId("where")).toHaveTextContent("app=a1");
    expect(screen.getByTestId("where")).toHaveTextContent("view=kanban");
  });

  it("opens the panel straight from an address with app in it", async () => {
    setUp([app()]);
    renderPage("/applications?app=a1");
    expect(await screen.findByRole("dialog", { name: "Acme" })).toBeInTheDocument();
  });
});

describe("choosing the view", () => {
  it("starts on the table, and switches both ways", async () => {
    setUp([app()]);
    const user = userEvent.setup();
    renderPage("/applications");
    expect(await screen.findByRole("table")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Table" })).toHaveAttribute("aria-pressed", "true");
    await user.click(screen.getByRole("button", { name: "Kanban" }));
    expect(await screen.findByRole("region", { name: "Kanban board" })).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Table" }));
    expect(await screen.findByRole("table")).toBeInTheDocument();
  });

  it("remembers the last view for the next visit, and the address wins over it", async () => {
    setUp([app()]);
    const user = userEvent.setup();
    const first = renderPage("/applications");
    await user.click(await screen.findByRole("button", { name: "Kanban" }));
    first.unmount();
    renderPage("/applications");
    expect(await screen.findByRole("region", { name: "Kanban board" })).toBeInTheDocument();
    screen.getByRole("button", { name: "Table" }).click();
    expect(await screen.findByRole("table")).toBeInTheDocument();
  });

  it("ignores an unknown view in the address", async () => {
    setUp([app()]);
    renderPage("/applications?view=graph");
    expect(await screen.findByRole("table")).toBeInTheDocument();
  });

  it("keeps the view while filters change, and the filters while the view changes", async () => {
    setUp([app()]);
    const user = userEvent.setup();
    renderPage("/applications?view=kanban");
    await screen.findByRole("region", { name: "Kanban board" });
    await user.click(statusMenu());
    await user.click(screen.getByRole("checkbox", { name: "Applied" }));
    await waitFor(() => expect(screen.getByTestId("where")).toHaveTextContent("status=Applied"));
    expect(screen.getByTestId("where")).toHaveTextContent("view=kanban");
    await user.click(screen.getByRole("button", { name: "Table" }));
    await waitFor(() => expect(screen.getByTestId("where")).toHaveTextContent("view=table"));
    expect(screen.getByTestId("where")).toHaveTextContent("status=Applied");
  });
});

describe("moving a card", () => {
  it("uses the Move to… menu, without dragging", async () => {
    setUp([app()]);
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole("button", { name: "Move Acme to…" }));
    const move = screen.getByRole("button", { name: "Move" });
    expect(move).toBeDisabled(); // the same status
    await user.selectOptions(screen.getByLabelText("Move Acme to"), "Assessment");
    await user.click(move);
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatchObject({ method: "POST", path: "/api/applications/a1/status" });
    expect(sent[0].body).toEqual({ expected: "Applied", value: "Assessment", confirm: false });
    expect(await screen.findByText("Moved Acme to Assessment.")).toBeInTheDocument();
    await waitFor(() => expect(within(column("Assessment")).getByRole("button", { name: "Acme" })).toBeInTheDocument());
  });

  it("can be cancelled from the menu", async () => {
    setUp([app()]);
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole("button", { name: "Move Acme to…" }));
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByRole("button", { name: "Move Acme to…" })).toBeInTheDocument();
    expect(sent).toHaveLength(0);
  });

  it.each(["Accepted", "Rejected", "Withdrawn"])("asks before moving to %s", async (status) => {
    setUp([app()]);
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole("button", { name: "Move Acme to…" }));
    await user.selectOptions(screen.getByLabelText("Move Acme to"), status);
    await user.click(screen.getByRole("button", { name: "Move" }));
    const dialog = await screen.findByRole("alertdialog");
    expect(dialog).toHaveTextContent(`Move Acme to ${status}?`);
    expect(sent).toHaveLength(0);
    await user.click(within(dialog).getByRole("button", { name: `Yes, move to ${status}` }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0].body).toEqual({ expected: "Applied", value: status, confirm: true });
  });

  it("sends nothing when the confirmation is cancelled, with the button or Esc", async () => {
    setUp([app()]);
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole("button", { name: "Move Acme to…" }));
    await user.selectOptions(screen.getByLabelText("Move Acme to"), "Rejected");
    await user.click(screen.getByRole("button", { name: "Move" }));
    expect(await screen.findByRole("alertdialog")).toBeInTheDocument();
    expect(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Cancel" })).toHaveFocus();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    expect(sent).toHaveLength(0);
  });

  it("moves a card dropped on another column", async () => {
    setUp([app()]);
    renderPage();
    const card = (await screen.findByRole("button", { name: "Acme" })).closest("li")!;
    fireEvent.dragStart(card);
    fireEvent.dragOver(column("Technical Interview"));
    fireEvent.drop(column("Technical Interview"));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0].body).toEqual({ expected: "Applied", value: "Technical Interview", confirm: false });
  });

  it("asks before a drop on Rejected, and does nothing for a drop on its own column", async () => {
    setUp([app()]);
    renderPage();
    const card = (await screen.findByRole("button", { name: "Acme" })).closest("li")!;
    fireEvent.dragStart(card);
    fireEvent.drop(column("Applied"));
    expect(sent).toHaveLength(0);
    fireEvent.dragStart(card);
    fireEvent.drop(column("Rejected"));
    expect(await screen.findByRole("alertdialog")).toHaveTextContent("Move Acme to Rejected?");
    expect(sent).toHaveLength(0);
  });

  it("says nothing was changed when the move fails", async () => {
    setUp([app()]);
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole("button", { name: "Move Acme to…" }));
    await user.selectOptions(screen.getByLabelText("Move Acme to"), "Assessment");
    statusReply = { status: 409, body: { title: "Conflict", detail: "The status changed since you loaded this application." } };
    await user.click(screen.getByRole("button", { name: "Move" }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Couldn't move Acme.");
    expect(alert).toHaveTextContent("The status changed since you loaded this application.");
    expect(alert).toHaveTextContent("Nothing was changed.");
    expect(within(column("Applied")).getByRole("button", { name: "Acme" })).toBeInTheDocument();
  });
});
