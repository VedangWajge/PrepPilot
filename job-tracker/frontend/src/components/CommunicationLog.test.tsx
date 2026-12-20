import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ApplicationDetail, CommunicationEntry, ContactDetail } from "../api/types";
import { ApplicationPage } from "../pages/applications/detail/ApplicationPage";
import { ContactPage } from "../pages/contacts/ContactPage";

const entry = (over: Partial<CommunicationEntry> = {}): CommunicationEntry => ({
  id: "m1",
  application_id: "a1",
  contact_id: "c1",
  contact_name: "Asha Rao",
  channel: "email",
  direction: "inbound",
  source: "manual",
  occurred_at: "2026-12-05T09:00:00Z",
  original_text: "  Hi Vedang,\n\n   please send your resume.  ",
  corrects_id: null,
  summaries: [],
  ...over,
});

let entries: CommunicationEntry[];
let posts: Array<Record<string, unknown>>;
let failWith: { status: number; body: unknown } | null;

function application(): ApplicationDetail {
  return {
    id: "a1", company: "Acme", role: "Backend Engineer", location: null, work_mode: null, source: null, job_link: null,
    applied_on: "2026-12-01", status: "Applied", resume_label: null, next_followup_on: null, followup_due_on: null, reply_received: false, last_communication_on: null,
    salary: null, needs_review: false, review_reason: null, updated_at: "2026-12-01T09:00:00Z", removed_from_sheet_at: null,
    pending_suggestions: 0, legacy_contact: null, sheet_notes: null, notes_long: null, job_description: null,
    sheet_synced_at: null, created_at: "2026-12-01T09:00:00Z", suggestions: [], activity: [],
    contacts: [{ link_id: "l1", contact_id: "c1", name: "Asha Rao", email: null, linkedin_url: null, company: null, designation: null, contact_type: null, role_on_application: null, referral_status: "none", connection_status: "none", followup_interval_days: null, last_communication_at: null }],
    communications: entries,
    followups: [],
    followup_interval_days: null,
  };
}

function person(): ContactDetail {
  return {
    id: "c1", name: "Asha Rao", email: null, phone_e164: null, linkedin_url: null, company: null, designation: null,
    contact_type: null, notes: null, created_at: "2026-12-01T09:00:00Z", updated_at: "2026-12-01T09:00:00Z",
    applications: [{ link_id: "l1", application_id: "a1", company: "Acme", role: "Backend Engineer", status: "Applied", role_on_application: null, referral_status: "none", connection_status: "none", last_communication_at: null }],
    activity: [], communications: entries,
  };
}

function setUp(list: CommunicationEntry[]) {
  entries = list;
  posts = [];
  failWith = null;
  const meta = document.createElement("meta");
  meta.name = "preppilot-token";
  meta.content = "tok";
  document.head.append(meta);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: { method?: string; body?: string }) => {
      const method = init?.method ?? "GET";
      if (method === "POST" && url === "/api/communications") {
        if (failWith) return { ok: false, status: failWith.status, json: async () => failWith!.body };
        const body = JSON.parse(init!.body!);
        posts.push(body);
        entries = [entry({ id: "m" + (entries.length + 1), ...body, contact_name: null, summaries: [] }), ...entries];
        return { ok: true, status: 201, json: async () => entries[0] };
      }
      if (url === "/api/applications/a1") return { ok: true, json: async () => application() };
      if (url === "/api/contacts/c1") return { ok: true, json: async () => person() };
      return { ok: true, json: async () => ({ total: 0, items: [] }) };
    }),
  );
}

function renderAt(path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/applications/:id" element={<ApplicationPage />} />
          <Route path="/contacts/:id" element={<ContactPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  document.head.querySelectorAll("meta[name=preppilot-token]").forEach((m) => m.remove());
});

describe("the communication log on an application", () => {
  it("shows each entry with its channel, direction and contact, and keeps the text exactly", async () => {
    setUp([entry()]);
    renderAt("/applications/a1?tab=contacts");
    const heading = await screen.findByRole("heading", { name: "Communications" });
    const list = within(heading.closest("section")!).getByRole("list");
    expect(within(list).getByText(/Email · I received it/)).toBeInTheDocument();
    expect(within(list).getByRole("link", { name: "Asha Rao" })).toHaveAttribute("href", "/contacts/c1");
    expect(list.querySelector("p")!.textContent).toBe("  Hi Vedang,\n\n   please send your resume.  ");
  });

  it("marks a correction and the entry it corrects", async () => {
    setUp([
      entry({ id: "m2", corrects_id: "m1", occurred_at: "2026-12-06T09:00:00Z", original_text: "fixed" }),
      entry({ id: "m1" }),
    ]);
    renderAt("/applications/a1?tab=contacts");
    expect(await screen.findByText(/^Correction of 5 Dec 2026/)).toBeInTheDocument();
    expect(screen.getByText("Corrected below")).toBeInTheDocument();
  });

  it("labels an AI summary and shows it beside the original, not instead of it", async () => {
    setUp([entry({ summaries: [{ id: "s1", text: "Who: Asha", provider: "gemini", state: "approved", approved_at: null }] })]);
    renderAt("/applications/a1?tab=contacts");
    expect(await screen.findByText("AI-generated · approved")).toBeInTheDocument();
    expect(screen.getByText("Who: Asha")).toBeInTheDocument();
    expect(screen.getByText(/please send your resume/)).toBeInTheDocument();
  });

  it("logs an entry, sending the text untrimmed with the chosen contact and an exact time", async () => {
    setUp([]);
    renderAt("/applications/a1?tab=contacts");
    await userEvent.click(await screen.findByRole("button", { name: "Log communication" }));
    const dialog = await screen.findByRole("dialog");
    const save = within(dialog).getByRole("button", { name: "Save entry" });
    expect(save).toBeDisabled();
    await userEvent.type(within(dialog).getByLabelText(/What was said/), "  Thanks!{enter}Regards  ");
    await userEvent.selectOptions(within(dialog).getByLabelText("Channel"), "linkedin");
    await userEvent.selectOptions(within(dialog).getByLabelText("Direction"), "outbound");
    await userEvent.selectOptions(within(dialog).getByLabelText("With"), "c1");
    await userEvent.click(save);
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]).toMatchObject({
      application_id: "a1", contact_id: "c1", channel: "linkedin", direction: "outbound",
      original_text: "  Thanks!\nRegards  ",
    });
    expect(String(posts[0].occurred_at)).toMatch(/Z$/);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(await screen.findByText(/Thanks!/)).toBeInTheDocument();
  });

  it("logs with no contact when none is chosen", async () => {
    setUp([]);
    renderAt("/applications/a1?tab=contacts");
    await userEvent.click(await screen.findByRole("button", { name: "Log communication" }));
    const dialog = await screen.findByRole("dialog");
    await userEvent.type(within(dialog).getByLabelText(/What was said/), "Phone screen booked");
    await userEvent.click(within(dialog).getByRole("button", { name: "Save entry" }));
    await waitFor(() => expect(posts[0]).toMatchObject({ application_id: "a1", contact_id: null }));
  });

  it("keeps what was typed and says nothing was saved when the server refuses", async () => {
    setUp([]);
    renderAt("/applications/a1?tab=contacts");
    await userEvent.click(await screen.findByRole("button", { name: "Log communication" }));
    const dialog = await screen.findByRole("dialog");
    failWith = { status: 422, body: { title: "Unprocessable Entity", detail: "The date can't be in the future." } };
    await userEvent.type(within(dialog).getByLabelText(/What was said/), "Hello");
    await userEvent.click(within(dialog).getByRole("button", { name: "Save entry" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("The date can't be in the future. Nothing was saved.");
    expect(within(dialog).getByLabelText(/What was said/)).toHaveValue("Hello");
  });

  it("saves a correction as a new entry that keeps the original's contact and application", async () => {
    setUp([entry()]);
    renderAt("/applications/a1?tab=contacts");
    await userEvent.click(await screen.findByRole("button", { name: /^Correct this entry from/ }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/original is kept as it was/)).toBeInTheDocument();
    expect(within(dialog).queryByLabelText("With")).toBeNull();
    await userEvent.type(within(dialog).getByLabelText(/What was said/), "Corrected text");
    await userEvent.click(within(dialog).getByRole("button", { name: "Save correction" }));
    await waitFor(() => expect(posts[0]).toMatchObject({ corrects_id: "m1", application_id: "a1", contact_id: "c1", original_text: "Corrected text", channel: "email", direction: "inbound" }));
  });
});

describe("the communication log on a contact", () => {
  it("logs against the contact, optionally about one of their applications", async () => {
    setUp([]);
    renderAt("/contacts/c1");
    await userEvent.click(await screen.findByRole("button", { name: "Log communication" }));
    const dialog = await screen.findByRole("dialog");
    await userEvent.type(within(dialog).getByLabelText(/What was said/), "Called about the role");
    await userEvent.selectOptions(within(dialog).getByLabelText("About"), "a1");
    await userEvent.click(within(dialog).getByRole("button", { name: "Save entry" }));
    await waitFor(() => expect(posts[0]).toMatchObject({ contact_id: "c1", application_id: "a1" }));
  });

  it("shows the application each entry is about, and nothing for a contact-only entry", async () => {
    setUp([entry(), entry({ id: "m2", application_id: null, original_text: "contact only" })]);
    renderAt("/contacts/c1");
    const heading = await screen.findByRole("heading", { name: "Communications" });
    const list = within(heading.closest("section")!).getByRole("list");
    const rows = within(list).getAllByRole("listitem");
    expect(within(rows[0]).getByRole("link", { name: /Acme/ })).toHaveAttribute("href", "/applications/a1");
    expect(within(rows[1]).queryByRole("link")).toBeNull();
  });
});
