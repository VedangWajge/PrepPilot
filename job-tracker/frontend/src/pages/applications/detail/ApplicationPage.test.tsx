import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ApplicationDetail } from "../../../api/types";
import { ApplicationPage } from "./ApplicationPage";
import { ApplicationsPage } from "../ApplicationsPage";

function detail(over: Partial<ApplicationDetail> = {}): ApplicationDetail {
  return {
    id: "a1",
    company: "Acme",
    role: "Backend Engineer",
    location: "Pune",
    work_mode: null,
    source: "Indeed",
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
    legacy_contact: "Priya (recruiter)",
    sheet_notes: "Spoke to HR on 3 Dec.",
    notes_long: "My own note",
    job_description: "Build APIs.",
    sheet_synced_at: null,
    created_at: "2026-12-01T09:00:00Z",
    suggestions: [],
    activity: [{ id: "x1", type: "created", actor: "me", payload: null, occurred_at: "2026-12-01T09:00:00Z" }],
    contacts: [],
    communications: [],
    followups: [],
    followup_interval_days: null,
    ...over,
  };
}

let current: ApplicationDetail;
let sent: Array<{ method: string; path: string; body: unknown }>;
let missing = false;

function setUp(d: ApplicationDetail, notFound = false) {
  current = d;
  missing = notFound;
  sent = [];
  const meta = document.createElement("meta");
  meta.name = "preppilot-token";
  meta.content = "tok";
  document.head.append(meta);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: { method?: string; body?: string }) => {
      const method = init?.method ?? "GET";
      const path = url.split("?")[0];
      if (path === "/api/applications") return { ok: true, json: async () => ({ total: 1, items: [current] }) };
      if (path === "/api/system/status") {
        return { ok: true, json: async () => ({ app_version: "0.1.0", google: { connected: true, account: "me", client_configured: true }, sync: { ready: true, not_ready_reason: null, last_run: null } }) };
      }
      if (missing) return { ok: false, status: 404, json: async () => ({ title: "Not found", detail: "No such application." }) };
      if (method !== "GET") {
        const body = init?.body ? JSON.parse(init.body) : undefined;
        sent.push({ method, path, body });
        if (path.endsWith("/review:clear")) current = { ...current, needs_review: false, review_reason: null };
        if (path.endsWith("/applications/a1") && method === "PATCH") {
          const changes = (body as { changes?: Record<string, { value: string | null }> }).changes ?? {};
          for (const [k, v] of Object.entries(changes)) (current as unknown as Record<string, unknown>)[k] = v.value;
        }
      }
      return { ok: true, json: async () => current };
    }),
  );
}

function Where() {
  const l = useLocation();
  return <output data-testid="where">{l.pathname + l.search}</output>;
}

function renderAt(path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/applications" element={<ApplicationsPage />} />
          <Route path="/applications/:id" element={<ApplicationPage />} />
        </Routes>
        <Where />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  document.head.querySelectorAll("meta[name=preppilot-token]").forEach((m) => m.remove());
});

describe("the full application page", () => {
  it("shows the header and the five tabs, Interview prep marked Coming soon", async () => {
    setUp(detail({ needs_review: true, review_reason: "Missing job title" }));
    renderAt("/applications/a1");
    expect(await screen.findByRole("heading", { level: 1, name: "Acme" })).toBeInTheDocument();
    const tabs = within(screen.getByRole("tablist", { name: "Application sections" })).getAllByRole("tab");
    expect(tabs.map((t) => t.textContent)).toEqual(["Overview", "Timeline", "Contacts", "Notes", "Interview prepComing soon"]);
    expect(screen.getAllByText("Needs review").length).toBeGreaterThan(0);
  });

  it("opens on Overview with the fields, status and review actions", async () => {
    setUp(detail({ needs_review: true, review_reason: "Missing job title" }));
    renderAt("/applications/a1");
    expect(await screen.findByLabelText("Company")).toHaveValue("Acme");
    expect(screen.getByLabelText("Job description")).toHaveValue("Build APIs.");
    expect(screen.getByRole("button", { name: "Clear review" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save status" })).toBeInTheDocument();
  });

  it("clears the review flag without touching the status", async () => {
    setUp(detail({ needs_review: true, review_reason: "Missing job title" }));
    renderAt("/applications/a1");
    await userEvent.click(await screen.findByRole("button", { name: "Clear review" }));
    await waitFor(() => expect(sent).toContainEqual(expect.objectContaining({ method: "POST", path: "/api/applications/a1/review:clear" })));
    expect(sent.some((s) => s.path.endsWith("/status"))).toBe(false);
  });

  it("moves between tabs by click and by arrow keys, and keeps the tab in the address", async () => {
    setUp(detail());
    renderAt("/applications/a1");
    await screen.findByLabelText("Company");
    await userEvent.click(screen.getByRole("tab", { name: "Timeline" }));
    expect(screen.getByTestId("where")).toHaveTextContent("/applications/a1?tab=timeline");
    expect(screen.getByRole("heading", { name: "History" })).toBeInTheDocument();
    screen.getByRole("tab", { name: "Timeline" }).focus();
    await userEvent.keyboard("{ArrowRight}");
    expect(screen.getByRole("tab", { name: "Contacts" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tab", { name: "Contacts" })).toHaveFocus();
    await userEvent.keyboard("{End}");
    expect(screen.getByRole("tab", { name: /Interview prep/ })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText("Interview preparation is coming soon")).toBeInTheDocument();
  });

  it("shows the old Sheet contact, and an empty state when no contact is linked", async () => {
    setUp(detail());
    renderAt("/applications/a1?tab=contacts");
    expect(await screen.findByText("Priya (recruiter)")).toBeInTheDocument();
    expect(screen.getByText("No linked contacts yet")).toBeInTheDocument();
  });

  it("edits the long note on the Notes tab and shows the Sheet notes read-only", async () => {
    setUp(detail());
    renderAt("/applications/a1?tab=notes");
    const note = await screen.findByRole("textbox", { name: "Notes" });
    expect(screen.getByText("Spoke to HR on 3 Dec.")).toBeInTheDocument();
    expect(screen.getByText("Sheet notes (historical)")).toBeInTheDocument();
    await userEvent.clear(note);
    await userEvent.type(note, "Updated");
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(sent.some((s) => s.method === "PATCH")).toBe(true));
    const patch = sent.find((s) => s.method === "PATCH")!;
    expect(JSON.stringify(patch.body)).toContain("notes_long");
  });

  it("asks before leaving with unsaved edits, and leaves when told to", async () => {
    setUp(detail());
    renderAt("/applications/a1");
    await userEvent.type(await screen.findByLabelText("Location"), "X");
    await userEvent.click(screen.getByRole("link", { name: "Applications" }));
    expect(screen.getByRole("alert")).toHaveTextContent("unsaved changes");
    expect(screen.getByTestId("where")).toHaveTextContent("/applications/a1");
    await userEvent.click(screen.getByRole("button", { name: "Keep editing" }));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("link", { name: "Applications" }));
    await userEvent.click(screen.getByRole("button", { name: "Discard and leave" }));
    expect(screen.getByTestId("where")).toHaveTextContent("/applications");
    expect(screen.getByTestId("where")).not.toHaveTextContent("/a1");
  });

  it("goes back to the list without asking when nothing changed", async () => {
    setUp(detail());
    renderAt("/applications/a1");
    await userEvent.click(await screen.findByRole("link", { name: "Applications" }));
    expect(await screen.findByRole("heading", { name: "Applications" })).toBeInTheDocument();
  });

  it("says so when the application does not exist", async () => {
    setUp(detail(), true);
    renderAt("/applications/zzz");
    expect(await screen.findByText("Application not found")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Applications" })).toBeInTheDocument();
  });
});

const followup = (over: Record<string, unknown> = {}) => ({
  id: "f1", application_id: "a1", company: "Acme", role: "Backend Engineer", application_status: "Applied",
  application_contact_id: null, contact_id: null, contact_name: null, due_on: "2026-12-27", interval_days: 7,
  state: "scheduled", display_state: "scheduled", overdue_days: 0, channel_used: null, completed_at: null,
  communication_id: null, created_at: "2026-12-20T09:00:00Z", ...over,
});

describe("the follow-up section on the application page", () => {
  it("says when nothing is scheduled and mentions the Sheet's date", async () => {
    setUp(detail({ next_followup_on: "2026-12-30" }));
    renderAt("/applications/a1");
    expect(await screen.findByText(/No follow-up scheduled in the app\. The Sheet has 30 Dec 2026/)).toBeInTheDocument();
  });

  it("lists an open follow-up with its actions, and keeps finished ones under History", async () => {
    setUp(
      detail({
        followups: [
          followup(),
          followup({ id: "f0", state: "done", display_state: "done", due_on: "2026-12-10", channel_used: "email" }),
        ] as unknown as ApplicationDetail["followups"],
      }),
    );
    renderAt("/applications/a1");
    expect(await screen.findByRole("button", { name: "Mark as done" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Change date" })).toBeInTheDocument();
    expect(screen.getByText("History (1)")).toBeInTheDocument();
  });

  it("schedules a follow-up for the chosen date", async () => {
    setUp(detail());
    renderAt("/applications/a1");
    await userEvent.click(await screen.findByRole("button", { name: /^Schedule/ }));
    const date = await screen.findByLabelText("Follow up on");
    fireEvent.change(date, { target: { value: "2026-12-28" } });
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Schedule" }));
    await waitFor(() => expect(sent.some((s) => s.method === "POST" && s.path === "/api/applications/a1/followups")).toBe(true));
    expect(sent.find((s) => s.path === "/api/applications/a1/followups")!.body).toMatchObject({ due_on: "2026-12-28" });
  });

  it("saves this application's own interval", async () => {
    setUp(detail());
    renderAt("/applications/a1");
    const box = await screen.findByLabelText("Repeat every (days)");
    await userEvent.type(box, "12");
    await userEvent.click(screen.getByRole("button", { name: "Save", description: "" }));
    await waitFor(() => expect(sent).toContainEqual({ method: "PUT", path: "/api/applications/a1/followup-interval", body: { interval_days: 12 } }));
  });
});

describe("Open full page in the side panel", () => {
  it("links to the application page", async () => {
    setUp(detail());
    renderAt("/applications");
    await userEvent.click(await screen.findByRole("button", { name: "Acme" }));
    const link = await screen.findByRole("link", { name: "Open full page" });
    expect(link).toHaveAttribute("href", "/applications/a1");
    await userEvent.click(link);
    expect(await screen.findByRole("heading", { level: 1, name: "Acme" })).toBeInTheDocument();
  });

  it("asks first when the panel has unsaved edits", async () => {
    setUp(detail());
    renderAt("/applications");
    await userEvent.click(await screen.findByRole("button", { name: "Acme" }));
    await userEvent.type(await screen.findByLabelText("Location"), "X");
    await userEvent.click(screen.getByRole("link", { name: "Open full page" }));
    expect(screen.getByRole("alert")).toHaveTextContent("unsaved changes");
    expect(screen.getByTestId("where")).toHaveTextContent("/applications");
    expect(screen.getByTestId("where")).not.toHaveTextContent("/applications/a1");
  });
});
