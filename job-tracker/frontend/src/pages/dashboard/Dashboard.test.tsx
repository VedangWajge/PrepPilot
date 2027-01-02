import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../../App";
import type { ApplicationSummary, Dashboard as DashboardData } from "../../api/types";
import { STATUSES } from "../../lib/statuses";

function app(over: Partial<ApplicationSummary> = {}): ApplicationSummary {
  return {
    id: "a1",
    company: "Acme",
    role: "Backend Engineer",
    location: null,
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
    needs_review: true,
    review_reason: "Possible duplicate of Acme, Backend Engineer",
    updated_at: "2026-12-01T09:00:00Z",
    removed_from_sheet_at: null,
    pending_suggestions: 0,
    ...over,
  };
}

let flagged: ApplicationSummary[];
let requested: string[];
let dashboard: DashboardData;
let dashboardFails = false;

function dashboardData(over: Partial<DashboardData> = {}): DashboardData {
  return {
    today: "2026-12-17",
    total: 0,
    added_this_week: 0,
    by_status: STATUSES.map((status) => ({ status, count: 0 })),
    other_status: 0,
    followups: { total: 0, items: [], due_today: 0, overdue: 0 },
    upcoming: { total: 0, items: [] },
    needs_review: { total: 0, items: [] },
    reply_received: { total: 0, items: [] },
    recent_activity: [],
    ...over,
  };
}

function setUp(list: ApplicationSummary[], failList = false, data: DashboardData = dashboardData()) {
  flagged = list;
  dashboard = data;
  dashboardFails = false;
  requested = [];
  const meta = document.createElement("meta");
  meta.name = "preppilot-token";
  meta.content = "tok";
  document.head.append(meta);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: { method?: string }) => {
      const method = init?.method ?? "GET";
      const [path, query = ""] = url.split("?");
      requested.push(`${method} ${path}${query ? "?" + query : ""}`);
      if (path === "/api/dashboard") {
        if (dashboardFails) return { ok: false, status: 500, json: async () => ({ title: "Server error", detail: "Boom" }) };
        return { ok: true, json: async () => dashboard };
      }
      if (path === "/api/applications") {
        if (failList) return { ok: false, status: 500, json: async () => ({ title: "Server error", detail: "Boom" }) };
        return { ok: true, json: async () => ({ total: flagged.length, items: flagged }) };
      }
      if (method === "POST" && path === "/api/followups:cancel-overdue") {
        return { ok: true, json: async () => ({ cleared: 2, followups: 1, sheet_dates: 1 }) };
      }
      const id = path.split("/")[3];
      const found = flagged.find((i) => i.id === id)!;
      if (method === "POST" && path.endsWith("/review:clear")) {
        flagged = flagged.filter((i) => i.id !== id);
        return { ok: true, json: async () => ({ ...found, needs_review: false, review_reason: null, legacy_contact: null, sheet_notes: null, notes_long: null, job_description: null, sheet_synced_at: null, created_at: "2026-12-01T09:00:00Z", suggestions: [], activity: [], contacts: [], communications: [], followups: [], followup_interval_days: null }) };
      }
      return { ok: true, json: async () => ({ ...found, legacy_contact: null, sheet_notes: null, notes_long: null, job_description: null, sheet_synced_at: null, created_at: "2026-12-01T09:00:00Z", suggestions: [], activity: [], contacts: [], communications: [], followups: [], followup_interval_days: null }) };
    }),
  );
}

function renderDashboard() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={["/"]}>
        <App />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  document.head.querySelectorAll("meta[name=preppilot-token]").forEach((m) => m.remove());
});

describe("the dashboard's Needs Review list", () => {
  it("asks only for flagged applications and shows each with its reason", async () => {
    setUp([app(), app({ id: "a2", company: "(Company not in email – Indeed)", role: null, review_reason: "Missing job title" })]);
    renderDashboard();
    const list = await within(await screen.findByRole("region", { name: "Needs review" })).findByRole("list");
    expect(within(list).getByText("Acme")).toBeInTheDocument();
    expect(within(list).getByText("Possible duplicate of Acme, Backend Engineer")).toBeInTheDocument();
    expect(within(list).getByText("Company unknown (Indeed)")).toBeInTheDocument();
    expect(within(list).getByText("Missing job title")).toBeInTheDocument();
    expect(requested.some((r) => r === "GET /api/applications?needs_review=true")).toBe(true);
  });

  it("shows the count beside Dashboard in the navigation", async () => {
    setUp([app(), app({ id: "a2", company: "Globex" })]);
    renderDashboard();
    const link = await screen.findByRole("link", { name: /Dashboard.*2 need review/ });
    expect(link).toBeInTheDocument();
  });

  it("says so when nothing needs review, and shows no count", async () => {
    setUp([]);
    renderDashboard();
    expect(await screen.findByText("Nothing needs review")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Dashboard" })).toBeInTheDocument();
  });

  it("shows an error with Retry when the list cannot load", async () => {
    setUp([], true);
    renderDashboard();
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't load the review list");
    expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
  });

  it("opens the panel, and clearing the flag removes the row and the count", async () => {
    setUp([app()]);
    renderDashboard();
    await userEvent.click(await screen.findByRole("button", { name: "Acme" }));
    const panel = await screen.findByRole("dialog");
    await userEvent.click(await within(panel).findByRole("button", { name: "Clear review" }));
    await waitFor(() => expect(requested).toContain("POST /api/applications/a1/review:clear"));
    await waitFor(() => expect(screen.getByText("Nothing needs review")).toBeInTheDocument());
    expect(screen.queryByText(/need review/)).not.toBeInTheDocument();
  });
});

function row(over: Partial<ApplicationSummary> = {}) {
  return app({ needs_review: false, review_reason: null, ...over });
}

describe("the dashboard's numbers and lists", () => {
  const rich = () =>
    dashboardData({
      total: 181,
      added_this_week: 28,
      by_status: STATUSES.map((status) => ({ status, count: status === "Applied" ? 59 : status === "Ghosted" ? 108 : status === "Rejected" ? 10 : 0 })),
      followups: {
        total: 3,
        due_today: 1,
        overdue: 2,
        items: [
          row({ id: "f1", company: "Overdue Co", next_followup_on: "2026-12-14", followup_due_on: "2026-12-14" }),
          row({ id: "f2", company: "Today Co", next_followup_on: "2026-12-17", followup_due_on: "2026-12-17" }),
        ],
      },
      upcoming: { total: 1, items: [row({ id: "u1", company: "Interview Co", status: "Technical Interview", next_followup_on: "2026-12-20", followup_due_on: "2026-12-20" })] },
      needs_review: { total: 1, items: [app()] },
      recent_activity: [
        { id: "r1", type: "status_changed", actor: "me", payload: { from: "Applied", to: "Offer" }, occurred_at: "2026-12-17T04:00:00Z", application_id: "a1", company: "Acme", role: "Backend Engineer" },
        { id: "r2", type: "imported_from_sheet", actor: "sync", payload: null, occurred_at: "2026-12-16T04:00:00Z", application_id: null, company: null, role: null },
      ],
    });

  it("shows the four stat tiles with their notes", async () => {
    setUp([app()], false, rich());
    renderDashboard();
    const tiles = within(await screen.findByRole("group", { name: "Summary" }));
    expect(tiles.getByText("181")).toBeInTheDocument();
    expect(tiles.getByText("+28 this week")).toBeInTheDocument();
    expect(tiles.getByText("2 overdue")).toBeInTheDocument();
    expect(tiles.getByText("Next: 20 Dec 2026")).toBeInTheDocument();
    expect(tiles.getByText("Needs a look")).toBeInTheDocument();
  });

  it("makes each stat tile a link to the list behind it", async () => {
    setUp([app()], false, rich());
    renderDashboard();
    const tiles = within(await screen.findByRole("group", { name: "Summary" }));
    expect(tiles.getByRole("link", { name: /Total applications/ })).toHaveAttribute("href", "/applications");
    expect(tiles.getByRole("link", { name: /Follow-ups due/ })).toHaveAttribute("href", "/followups");
    expect(tiles.getByRole("link", { name: /Needs review/ })).toHaveAttribute("href", "/applications?review=1");
    const href = tiles.getByRole("link", { name: /Interviews and assessments/ }).getAttribute("href") ?? "";
    expect(new URLSearchParams(href.split("?")[1]).getAll("status")).toEqual([
      "Assessment",
      "Interview Scheduled",
      "Technical Interview",
      "HR Interview",
    ]);
  });

  it("draws the pipeline strip: one linked segment per stage, with its count and share", async () => {
    setUp([app()], false, rich());
    renderDashboard();
    const strip = within(await screen.findByRole("navigation", { name: "Pipeline" }));
    const segments = strip.getAllByRole("link");
    expect(segments).toHaveLength(5);
    expect(segments[0]).toHaveTextContent("Applied");
    expect(segments[0]).toHaveTextContent("59");
    expect(segments[0]).toHaveTextContent("33% of all"); // 59 of 177 counted
    const applied = new URLSearchParams((segments[0].getAttribute("href") ?? "").split("?")[1]).getAll("status");
    expect(applied).toEqual(["Applied", "Referral Requested"]);
    expect(segments[3]).toHaveTextContent("Rejected");
    expect(segments[3]).toHaveTextContent("10");
    // Ghosted (108) sits with the parked and closed ones.
    expect(segments[4]).toHaveTextContent("108");
  });

  it("lists due and overdue follow-ups with an Overdue chip only on the late one", async () => {
    setUp([app()], false, rich());
    renderDashboard();
    const due = within(await screen.findByRole("region", { name: "Due today" }));
    expect(await due.findByText("Overdue Co")).toBeInTheDocument();
    expect(due.getByText("Today Co")).toBeInTheDocument();
    expect(due.getAllByText("Overdue")).toHaveLength(1);
    expect(due.getByText(/Showing 2 of 3/)).toBeInTheDocument();
    const coming = within(screen.getByRole("region", { name: "Coming up" }));
    expect(coming.getByText("Interview Co")).toBeInTheDocument();
  });

  it("opens the side panel from a dashboard row", async () => {
    setUp([app()], false, rich());
    renderDashboard();
    await userEvent.click(await within(await screen.findByRole("region", { name: "Coming up" })).findByRole("button", { name: "Interview Co" }));
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
  });

  it("draws a bar for each status in use, in pipeline order, split into open and closed", async () => {
    setUp([app()], false, rich());
    renderDashboard();
    const chart = within(await screen.findByRole("region", { name: "By status" }));
    const open = within(chart.getByRole("list", { name: "Open" })).getAllByRole("link");
    const closed = within(chart.getByRole("list", { name: "Closed" })).getAllByRole("link");
    expect(open[0]).toHaveAccessibleName(/^Applied 59/);
    expect(open[0]).toHaveAttribute("href", "/applications?status=Applied");
    expect(closed[closed.length - 1]).toHaveAccessibleName(/^Ghosted 108/);
    expect(chart.queryByRole("link", { name: /^Wishlist/ })).not.toBeInTheDocument();
    expect(chart.getByText(/^None yet:/)).toHaveTextContent("Wishlist");
  });

  it("switches the status chart to a table with counts and shares", async () => {
    setUp([app()], false, rich());
    renderDashboard();
    await userEvent.click(await screen.findByRole("button", { name: "Show table" }));
    const table = screen.getByRole("table");
    const applied = within(table).getByRole("row", { name: /Applied/ });
    expect(applied).toHaveTextContent("59");
    expect(applied).toHaveTextContent("33%");
    await userEvent.click(screen.getByRole("button", { name: "Show chart" }));
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });

  it("lists recent activity in words, newest first", async () => {
    setUp([app()], false, rich());
    renderDashboard();
    const feed = within(await screen.findByRole("region", { name: "Recent activity" }));
    const items = await feed.findAllByRole("listitem");
    expect(items[0]).toHaveTextContent("Acme");
    expect(items[0]).toHaveTextContent("Applied → Offer");
    expect(items[1]).toHaveTextContent("Brought in from the Sheet");
    expect(items[1]).toHaveTextContent("Sheet sync");
  });

  it("clears the overdue follow-ups only after a confirmation, and says what it did", async () => {
    setUp([app()], false, rich());
    const user = userEvent.setup();
    renderDashboard();
    await user.click(await screen.findByRole("button", { name: "Clear 2 overdue" }));
    const dialog = screen.getByRole("dialog", { name: "Clear overdue follow-ups?" });
    expect(within(dialog).getByText(/2 follow-ups are overdue/)).toBeInTheDocument();
    expect(requested).not.toContain("POST /api/followups:cancel-overdue");
    await user.click(within(dialog).getByRole("button", { name: "Clear 2" }));
    expect(await screen.findByText("Cleared 2 overdue follow-ups. Nothing was deleted.")).toHaveAttribute("role", "status");
    expect(requested).toContain("POST /api/followups:cancel-overdue");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("cancelling the confirmation clears nothing, and with nothing overdue there is no button", async () => {
    setUp([app()], false, rich());
    const user = userEvent.setup();
    const { unmount } = renderDashboard();
    await user.click(await screen.findByRole("button", { name: "Clear 2 overdue" }));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancel" }));
    expect(requested).not.toContain("POST /api/followups:cancel-overdue");
    unmount();
    setUp([app()]);
    renderDashboard();
    await screen.findByText("No follow-ups due");
    expect(screen.queryByRole("button", { name: /overdue/ })).not.toBeInTheDocument();
  });

  it("shows only the 3 newest activity entries until you ask for more", async () => {
    const data = rich();
    data.recent_activity = Array.from({ length: 6 }, (_, i) => ({
      id: `r${i}`, type: "status_changed", actor: "me", payload: { from: "Applied", to: "Offer" },
      occurred_at: "2026-12-17T04:00:00Z", application_id: `a${i}`, company: `Company ${i}`, role: null,
    }));
    setUp([app()], false, data);
    const user = userEvent.setup();
    renderDashboard();
    const feed = within(await screen.findByRole("region", { name: "Recent activity" }));
    expect(await feed.findAllByRole("listitem")).toHaveLength(3);
    expect(feed.getByText("Showing 3 of 6.")).toBeInTheDocument();
    await user.click(feed.getByRole("button", { name: "Show more" }));
    expect(feed.getAllByRole("listitem")).toHaveLength(6);
    await user.click(feed.getByRole("button", { name: "Show fewer" }));
    expect(feed.getAllByRole("listitem")).toHaveLength(3);
  });

  it("explains each empty list instead of leaving a blank", async () => {
    setUp([]);
    renderDashboard();
    expect(await screen.findByText("No follow-ups due")).toBeInTheDocument();
    expect(screen.getByText("No interviews or assessments")).toBeInTheDocument();
    expect(screen.getByText("No activity yet")).toBeInTheDocument();
    expect(screen.getByText("All clear")).toBeInTheDocument();
  });

  it("shows an error with Retry when the numbers cannot load, and recovers", async () => {
    setUp([], false, rich());
    dashboardFails = true;
    renderDashboard();
    expect(await screen.findByText(/Couldn.t load the dashboard numbers/)).toBeInTheDocument();
    dashboardFails = false;
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("181")).toBeInTheDocument();
  });
  it("lists replies to review and links to the Follow-ups page", async () => {
    setUp([app()], false, {
      ...rich(),
      reply_received: { total: 1, items: [row({ id: "r9", company: "Replied Co", reply_received: true })] },
    });
    renderDashboard();
    const region = within(await screen.findByRole("region", { name: "Reply received: review" }));
    expect(region.getByText("Replied Co")).toBeInTheDocument();
    expect(region.getByRole("link", { name: /follow-ups/i })).toHaveAttribute("href", "/followups?state=paused");
  });

  it("leaves the replies section out when there are none", async () => {
    setUp([app()], false, rich());
    renderDashboard();
    await screen.findByRole("region", { name: "Due today" });
    expect(screen.queryByRole("region", { name: "Reply received: review" })).not.toBeInTheDocument();
  });
});
