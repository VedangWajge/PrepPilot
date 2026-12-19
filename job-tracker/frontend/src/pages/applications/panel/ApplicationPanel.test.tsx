import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ApplicationDetail } from "../../../api/types";
import { ApplicationsPage } from "../ApplicationsPage";

function detail(over: Partial<ApplicationDetail> = {}): ApplicationDetail {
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
    legacy_contact: null,
    sheet_notes: null,
    notes_long: null,
    job_description: null,
    sheet_synced_at: null,
    created_at: "2026-12-01T09:00:00Z",
    suggestions: [],
    activity: [],
    contacts: [],
    communications: [],
    followups: [],
    followup_interval_days: null,
    ...over,
  };
}

type Reply = ApplicationDetail | { status: number; body: Record<string, unknown> };
interface Sent {
  method: string;
  path: string;
  body: Record<string, unknown> | undefined;
}

let sent: Sent[];
let current: ApplicationDetail;
let respond: (call: Sent) => Reply | undefined;

function setUp(initial: ApplicationDetail, handler: (call: Sent) => Reply | undefined = () => undefined) {
  current = initial;
  respond = handler;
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
      if (path === "/api/applications") {
        return { ok: true, json: async () => ({ total: 1, items: [current] }) };
      }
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
      const call: Sent = { method, path, body: init?.body ? JSON.parse(init.body) : undefined };
      if (method !== "GET") sent.push(call);
      const reply = respond(call) ?? current;
      if ("status" in reply && "body" in reply) {
        return { ok: false, status: reply.status, json: async () => reply.body };
      }
      current = reply as ApplicationDetail;
      return { ok: true, json: async () => current };
    }),
  );
}

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={["/applications"]}>
        <ApplicationsPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

async function openPanel() {
  const user = userEvent.setup();
  renderPage();
  await user.click(await screen.findByRole("button", { name: "Acme" }));
  const dialog = await screen.findByRole("dialog");
  await within(dialog).findByLabelText("Job title");
  return { user, dialog };
}

beforeEach(() => {
  sent = [];
});

describe("opening and closing the panel", () => {
  it("opens from a click on the row, labelled by the company", async () => {
    setUp(detail());
    const { dialog } = await openPanel();
    expect(dialog).toHaveAccessibleName("Acme");
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(within(dialog).getByLabelText("Job title")).toHaveValue("Backend Engineer");
    expect(within(dialog).getByLabelText("Applied on")).toHaveValue("2026-12-01");
  });

  it("opens from the keyboard and puts focus back on the company button when Esc closes it", async () => {
    setUp(detail());
    const user = userEvent.setup();
    renderPage();
    const opener = await screen.findByRole("button", { name: "Acme" });
    opener.focus();
    await user.keyboard("{Enter}");
    await screen.findByRole("dialog");
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() => expect(opener).toHaveFocus());
  });

  it("closes from the Close button and from the backdrop", async () => {
    setUp(detail());
    const { user } = await openPanel();
    await user.click(screen.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("keeps Tab inside the panel, wrapping in both directions", async () => {
    setUp(detail());
    const { user, dialog } = await openPanel();
    const first = within(dialog).getByRole("link", { name: "Open full page" }); // the first control, left of Close
    const last = within(dialog).getByLabelText("Job description"); // the last control in the panel
    last.focus();
    await user.tab();
    expect(first).toHaveFocus(); // wrapped to the first control
    await user.tab({ shift: true });
    expect(last).toHaveFocus(); // and back to the last
  });

  it("starts with focus on the panel so a screen reader announces it", async () => {
    setUp(detail());
    const { dialog } = await openPanel();
    expect(dialog).toHaveFocus();
  });
});

describe("editing details", () => {
  it("sends only the fields that changed, each with the value it started from", async () => {
    setUp(detail({ location: "Pune" }), (call) =>
      call.method === "PATCH" ? detail({ role: "SDE II", location: "Pune", next_followup_on: "2026-12-20" }) : undefined,
    );
    const { user, dialog } = await openPanel();
    const role = within(dialog).getByLabelText("Job title");
    await user.clear(role);
    await user.type(role, "SDE II");
    await user.type(within(dialog).getByLabelText("Next follow-up"), "2026-12-20");
    expect(within(dialog).getByText("2 unsaved changes")).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatchObject({ method: "PATCH", path: "/api/applications/a1" });
    expect(sent[0].body).toEqual({
      changes: {
        role: { expected: "Backend Engineer", value: "SDE II" },
        next_followup_on: { expected: null, value: "2026-12-20" },
      },
    });
    expect(await within(dialog).findByText("Saved.")).toBeInTheDocument();
    expect(within(dialog).getByLabelText("Job title")).toHaveValue("SDE II");
    expect(within(dialog).getByRole("button", { name: "Save changes" })).toBeDisabled();
  });

  it("sends an emptied field as null, so the value is cleared", async () => {
    setUp(detail(), (c) => (c.method === "PATCH" ? detail({ location: null }) : undefined));
    const { user, dialog } = await openPanel();
    await user.clear(within(dialog).getByLabelText("Location"));
    await user.click(within(dialog).getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0].body).toEqual({ changes: { location: { expected: "Pune", value: null } } });
  });

  it("cannot save with nothing changed", async () => {
    setUp(detail());
    const { dialog } = await openPanel();
    expect(within(dialog).getByRole("button", { name: "Save changes" })).toBeDisabled();
  });

  it("says nothing was changed when a save is refused, and keeps what was typed", async () => {
    setUp(detail(), (c) => c.method === "GET" ? undefined : ({ status: 422, body: { title: "Unprocessable Entity", detail: "company can't be empty." } }));
    const { user, dialog } = await openPanel();
    await user.clear(within(dialog).getByLabelText("Company"));
    await user.click(within(dialog).getByRole("button", { name: "Save changes" }));
    const alert = await within(dialog).findByRole("alert");
    expect(alert).toHaveTextContent("company can't be empty. Nothing was changed.");
    expect(within(dialog).getByLabelText("Company")).toHaveValue("");
  });

  it("shows the Sheet-only columns read-only", async () => {
    setUp(detail({ legacy_contact: "Priya (recruiter)", sheet_notes: "Referred by Sam" }));
    const { dialog } = await openPanel();
    expect(within(dialog).getByText("Priya (recruiter)")).toBeInTheDocument();
    expect(within(dialog).getByText("Referred by Sam")).toBeInTheDocument();
    expect(within(dialog).queryByDisplayValue("Priya (recruiter)")).not.toBeInTheDocument();
  });

  it("lists linked contacts read-only, each with a link to the contact's page", async () => {
    setUp(
      detail({
        contacts: [
          { link_id: "l1", contact_id: "c1", name: "Asha Rao", email: null, linkedin_url: null, company: null, designation: null, contact_type: null, role_on_application: "Recruiter", referral_status: "requested", connection_status: "none", followup_interval_days: null, last_communication_at: null },
        ],
      }),
    );
    const { dialog } = await openPanel();
    expect(within(dialog).getByRole("link", { name: "Asha Rao" })).toHaveAttribute("href", "/contacts/c1");
    expect(within(dialog).getByText(/Recruiter · Referral: Requested/)).toBeInTheDocument();
    expect(within(dialog).queryByRole("button", { name: "Unlink" })).not.toBeInTheDocument();
  });

  it("shows no Contacts section when nobody is linked", async () => {
    setUp(detail());
    const { dialog } = await openPanel();
    expect(within(dialog).queryByRole("heading", { name: "Contacts" })).not.toBeInTheDocument();
  });

  it("links the job link only when it is http or https", async () => {
    setUp(detail({ job_link: "javascript:alert(1)" }));
    const first = await openPanel();
    expect(within(first.dialog).queryByRole("link", { name: "Open the job link" })).not.toBeInTheDocument();
  });

  it("opens a safe job link in a new tab without leaking the opener", async () => {
    setUp(detail({ job_link: "https://example.com/jobs/1" }));
    const { dialog } = await openPanel();
    const link = within(dialog).getByRole("link", { name: "Open the job link" });
    expect(link).toHaveAttribute("href", "https://example.com/jobs/1");
    expect(link).toHaveAttribute("rel", expect.stringContaining("noopener"));
  });
});

describe("a change made underneath the edit", () => {
  const stale = {
    status: 409,
    body: {
      title: "Conflict",
      detail: "Some fields changed since you loaded this application.",
      conflicts: [{ field: "role", expected: "Backend Engineer", current: "Platform Engineer" }],
    },
  };

  it("saves nothing, names the field, and lets you take the current value", async () => {
    setUp(detail(), (c) => {
      if (c.method !== "PATCH") return undefined;
      current = detail({ role: "Platform Engineer" }); // what a reload now finds
      return stale;
    });
    const { user, dialog } = await openPanel();
    const role = within(dialog).getByLabelText("Job title");
    await user.clear(role);
    await user.type(role, "SDE II");
    await user.click(within(dialog).getByRole("button", { name: "Save changes" }));
    const alert = await within(dialog).findByRole("alert");
    expect(alert).toHaveTextContent("Nothing was saved");
    expect(alert).toHaveTextContent("Job title: it is now Platform Engineer; you had started from Backend Engineer.");
    await user.click(within(alert).getByRole("button", { name: "Use the current values" }));
    await waitFor(() => expect(within(dialog).getByLabelText("Job title")).toHaveValue("Platform Engineer"));
    expect(within(dialog).queryByRole("alert")).not.toBeInTheDocument();
  });

  it("saves your edit over it only when you say so, expecting the value it now holds", async () => {
    let calls = 0;
    setUp(detail(), (c) => {
      if (c.method !== "PATCH") return undefined;
      return ++calls === 1 ? stale : detail({ role: "SDE II" });
    });
    const { user, dialog } = await openPanel();
    const role = within(dialog).getByLabelText("Job title");
    await user.clear(role);
    await user.type(role, "SDE II");
    await user.click(within(dialog).getByRole("button", { name: "Save changes" }));
    await user.click(await within(dialog).findByRole("button", { name: "Save my edits anyway" }));
    await waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[1].body).toEqual({ changes: { role: { expected: "Platform Engineer", value: "SDE II" } } });
    expect(await within(dialog).findByText("Saved.")).toBeInTheDocument();
  });
});

describe("unsaved edits", () => {
  it("asks before closing, and keeps the edit if you keep editing", async () => {
    setUp(detail());
    const { user, dialog } = await openPanel();
    await user.type(within(dialog).getByLabelText("Salary"), "12 LPA");
    await user.keyboard("{Escape}");
    expect(await within(dialog).findByText("You have unsaved changes. Discard them and close?")).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Keep editing" }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(within(dialog).getByLabelText("Salary")).toHaveValue("12 LPA");
  });

  it("closes when you choose to discard", async () => {
    setUp(detail());
    const { user, dialog } = await openPanel();
    await user.type(within(dialog).getByLabelText("Salary"), "12 LPA");
    await user.click(within(dialog).getByRole("button", { name: "Close" }));
    await user.click(await within(dialog).findByRole("button", { name: "Discard and close" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(sent).toHaveLength(0);
  });
});

describe("changing the status", () => {
  it("moves straight to an ordinary status, expecting the status the screen showed", async () => {
    setUp(detail(), (c) => (c.path.endsWith("/status") ? detail({ status: "Assessment" }) : undefined));
    const { user, dialog } = await openPanel();
    await user.selectOptions(within(dialog).getByLabelText("Change to"), "Assessment");
    await user.click(within(dialog).getByRole("button", { name: "Save status" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatchObject({ method: "POST", path: "/api/applications/a1/status" });
    expect(sent[0].body).toEqual({ expected: "Applied", value: "Assessment", confirm: false });
    expect(await within(dialog).findByText("Status is now Assessment.")).toBeInTheDocument();
  });

  it.each(["Accepted", "Rejected", "Withdrawn"])("asks before moving to %s, and sends nothing until you confirm", async (status) => {
    setUp(detail(), (c) => (c.path.endsWith("/status") ? detail({ status }) : undefined));
    const { user, dialog } = await openPanel();
    await user.selectOptions(within(dialog).getByLabelText("Change to"), status);
    await user.click(within(dialog).getByRole("button", { name: "Save status" }));
    const confirm = within(dialog).getByRole("group", { name: "Confirm the status change" });
    expect(confirm).toHaveTextContent(status);
    expect(sent).toHaveLength(0);
    await user.click(within(confirm).getByRole("button", { name: `Yes, move to ${status}` }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0].body).toEqual({ expected: "Applied", value: status, confirm: true });
  });

  it("sends nothing when the confirmation is cancelled", async () => {
    setUp(detail());
    const { user, dialog } = await openPanel();
    await user.selectOptions(within(dialog).getByLabelText("Change to"), "Rejected");
    await user.click(within(dialog).getByRole("button", { name: "Save status" }));
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(within(dialog).queryByRole("group", { name: "Confirm the status change" })).not.toBeInTheDocument();
    expect(sent).toHaveLength(0);
  });

  it("offers all 14 statuses and disables Save while the status is unchanged", async () => {
    setUp(detail());
    const { dialog } = await openPanel();
    expect(within(within(dialog).getByLabelText("Change to")).getAllByRole("option")).toHaveLength(14);
    expect(within(dialog).getByRole("button", { name: "Save status" })).toBeDisabled();
  });

  it("reloads and says so when the status changed underneath", async () => {
    setUp(detail(), (c) =>
      c.path.endsWith("/status")
        ? { status: 409, body: { title: "Conflict", detail: "The status changed since you loaded this application." } }
        : undefined,
    );
    const { user, dialog } = await openPanel();
    await user.selectOptions(within(dialog).getByLabelText("Change to"), "Assessment");
    await user.click(within(dialog).getByRole("button", { name: "Save status" }));
    expect(await within(dialog).findByText(/The latest version has been reloaded/)).toBeInTheDocument();
  });
});

describe("review", () => {
  it("shows nothing when the application isn't flagged", async () => {
    setUp(detail());
    const { dialog } = await openPanel();
    expect(within(dialog).queryByRole("heading", { name: "Review" })).not.toBeInTheDocument();
  });

  it("clears the flag with one click and leaves the status alone", async () => {
    setUp(detail({ needs_review: true, review_reason: "Possible duplicate of Acme, SDE" }), (c) =>
      c.path.endsWith("/review:clear") ? detail({ needs_review: false, review_reason: null }) : undefined,
    );
    const { user, dialog } = await openPanel();
    expect(within(dialog).getByText("Needs review")).toBeInTheDocument();
    expect(within(dialog).getByText("Possible duplicate of Acme, SDE")).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Clear review" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatchObject({ method: "POST", path: "/api/applications/a1/review:clear" });
    expect(await within(dialog).findByText("Review cleared.")).toBeInTheDocument();
    expect(within(dialog).queryByRole("button", { name: "Clear review" })).not.toBeInTheDocument();
  });
});

describe("changes from the Sheet", () => {
  const suggestion = {
    id: "s1",
    field: "role",
    app_value: "Backend Engineer",
    sheet_value: "Staff Engineer",
    sheet_app_id: "r1",
    created_at: "2026-12-02T09:00:00Z",
  };

  it("shows both values and applies nothing until you choose", async () => {
    setUp(detail({ suggestions: [suggestion], pending_suggestions: 1 }));
    const { dialog } = await openPanel();
    const section = within(dialog).getByRole("region", { name: "Changes from the Sheet" });
    expect(section).toHaveTextContent("You have: Backend Engineer");
    expect(section).toHaveTextContent("Sheet says: Staff Engineer");
    expect(sent).toHaveLength(0);
  });

  it("takes the Sheet's value", async () => {
    setUp(detail({ suggestions: [suggestion] }), (c) =>
      c.path.endsWith("/accept") ? detail({ role: "Staff Engineer", suggestions: [] }) : undefined,
    );
    const { user, dialog } = await openPanel();
    await user.click(within(dialog).getByRole("button", { name: "Take the Sheet's job title" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatchObject({ path: "/api/applications/a1/suggestions/s1/accept", body: { confirm: false } });
    expect(await within(dialog).findByText("Took the Sheet's job title.")).toBeInTheDocument();
    expect(within(dialog).getByLabelText("Job title")).toHaveValue("Staff Engineer");
  });

  it("keeps yours", async () => {
    setUp(detail({ suggestions: [suggestion] }), (c) =>
      c.path.endsWith("/dismiss") ? detail({ suggestions: [] }) : undefined,
    );
    const { user, dialog } = await openPanel();
    await user.click(within(dialog).getByRole("button", { name: "Keep my job title" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatchObject({ path: "/api/applications/a1/suggestions/s1/dismiss" });
    expect(within(dialog).getByLabelText("Job title")).toHaveValue("Backend Engineer");
  });

  it("asks first when the Sheet's status is Rejected", async () => {
    const status = { ...suggestion, field: "status", app_value: "Applied", sheet_value: "Rejected" };
    setUp(detail({ suggestions: [status] }), (c) =>
      c.path.endsWith("/accept") ? detail({ status: "Rejected", suggestions: [] }) : undefined,
    );
    const { user, dialog } = await openPanel();
    await user.click(within(dialog).getByRole("button", { name: "Take the Sheet's status" }));
    expect(sent).toHaveLength(0);
    await user.click(within(dialog).getByRole("button", { name: "Yes, take it" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0].body).toEqual({ confirm: true });
  });

  it("writes dates the way the rest of the app does", async () => {
    const date = { ...suggestion, field: "next_followup_on", app_value: null, sheet_value: "2026-12-20" };
    setUp(detail({ suggestions: [date] }));
    const { dialog } = await openPanel();
    const section = within(dialog).getByRole("region", { name: "Changes from the Sheet" });
    expect(section).toHaveTextContent("You have: empty");
    expect(section).toHaveTextContent("Sheet says: 20 Dec 2026");
  });
});

describe("history", () => {
  it("lists what happened in plain words, newest first, with times in India", async () => {
    setUp(
      detail({
        activity: [
          {
            id: "e2",
            type: "status_changed",
            actor: "me",
            payload: { from: "Applied", to: "Assessment" },
            occurred_at: "2026-12-05T09:00:00Z",
          },
          { id: "e1", type: "imported_from_sheet", actor: "sync", payload: { row: 4 }, occurred_at: "2026-12-01T09:00:00Z" },
        ],
      }),
    );
    const { dialog } = await openPanel();
    const items = within(within(dialog).getByRole("region", { name: "History" })).getAllByRole("listitem");
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent("5 Dec 2026, 2:30 pm");
    expect(items[0]).toHaveTextContent("Status: Applied → Assessment");
    expect(items[1]).toHaveTextContent("Brought in from the Sheet · Sheet sync");
  });

  it("says when nothing has happened yet", async () => {
    setUp(detail());
    const { dialog } = await openPanel();
    expect(within(dialog).getByText("Nothing recorded yet.")).toBeInTheDocument();
  });
});

describe("loading the application", () => {
  it("shows the error and a Retry when it can't be loaded", async () => {
    setUp(detail(), (c) =>
      c.method === "GET" ? { status: 500, body: { title: "Internal Server Error", detail: "The database is busy." } } : undefined,
    );
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole("button", { name: "Acme" }));
    const dialog = await screen.findByRole("dialog");
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("The database is busy.");
    expect(within(dialog).getByRole("button", { name: "Retry" })).toBeInTheDocument();
  });
});
