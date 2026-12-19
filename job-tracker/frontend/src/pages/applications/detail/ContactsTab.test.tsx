import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ApplicationDetail, ContactSummary, LinkedContact } from "../../../api/types";
import { ApplicationPage } from "./ApplicationPage";

const linked = (over: Partial<LinkedContact> = {}): LinkedContact => ({
  link_id: "l1",
  contact_id: "c1",
  name: "Asha Rao",
  email: null,
  linkedin_url: null,
  company: "Acme",
  designation: "Recruiter",
  contact_type: "recruiter",
  role_on_application: null,
  referral_status: "none",
  connection_status: "none",
  followup_interval_days: null,
  last_communication_at: null,
  ...over,
});

const person = (id: string, name: string): ContactSummary => ({
  id, name, email: null, company: "Globex", designation: null, contact_type: null, linkedin_url: null, linked_applications: 0,
});

function base(contacts: LinkedContact[]): ApplicationDetail {
  return {
    id: "a1", company: "Acme", role: "Backend Engineer", location: null, work_mode: null, source: null, job_link: null,
    applied_on: "2026-12-01", status: "Applied", resume_label: null, next_followup_on: null, followup_due_on: null, reply_received: false, last_communication_on: null,
    salary: null, needs_review: false, review_reason: null, updated_at: "2026-12-01T09:00:00Z", removed_from_sheet_at: null,
    pending_suggestions: 0, legacy_contact: null, sheet_notes: null, notes_long: null, job_description: null,
    sheet_synced_at: null, created_at: "2026-12-01T09:00:00Z", suggestions: [], activity: [], contacts, communications: [], followups: [], followup_interval_days: null,
  };
}

let app: ApplicationDetail;
let directory: ContactSummary[];
let sent: Array<{ method: string; path: string; body: unknown }>;
let failNext: { status: number; body: unknown } | null;

function setUp(contacts: LinkedContact[], dir: ContactSummary[] = []) {
  app = base(contacts);
  directory = dir;
  sent = [];
  failNext = null;
  const meta = document.createElement("meta");
  meta.name = "preppilot-token";
  meta.content = "tok";
  document.head.append(meta);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: { method?: string; body?: string }) => {
      const method = init?.method ?? "GET";
      const path = url.split("?")[0];
      const body = init?.body ? JSON.parse(init.body) : undefined;
      if (path === "/api/contacts" && method === "GET") return { ok: true, json: async () => ({ total: directory.length, items: directory }) };
      if (method !== "GET") {
        sent.push({ method, path, body });
        if (failNext) {
          const f = failNext;
          failNext = null;
          return { ok: false, status: f.status, json: async () => f.body };
        }
        if (path === "/api/contacts" && method === "POST") return { ok: true, status: 201, json: async () => ({ id: "c9", name: body.name }) };
        const m = path.match(/^\/api\/applications\/a1\/contacts\/(.+)$/);
        if (m) {
          const cid = m[1];
          if (method === "POST") {
            const found = directory.find((d) => d.id === cid);
            app = { ...app, contacts: [...app.contacts, linked({ link_id: "l" + cid, contact_id: cid, name: found?.name ?? "New person", ...body })] };
          } else if (method === "PATCH") {
            app = { ...app, contacts: app.contacts.map((c) => (c.contact_id === cid ? { ...c, ...body } : c)) };
          } else {
            app = { ...app, contacts: app.contacts.filter((c) => c.contact_id !== cid) };
          }
        }
      }
      return { ok: true, json: async () => app };
    }),
  );
}

function renderTab() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={["/applications/a1?tab=contacts"]}>
        <Routes>
          <Route path="/applications/:id" element={<ApplicationPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  document.head.querySelectorAll("meta[name=preppilot-token]").forEach((m) => m.remove());
});

describe("an application's Contacts tab", () => {
  it("lists linked contacts with a link to each one's page", async () => {
    setUp([linked({ referral_status: "agreed" })]);
    renderTab();
    expect(await screen.findByRole("link", { name: "Asha Rao" })).toHaveAttribute("href", "/contacts/c1");
    expect(screen.getByLabelText("Referral")).toHaveValue("agreed");
  });

  it("saves only the link fields that changed", async () => {
    setUp([linked()]);
    renderTab();
    const save = await screen.findByRole("button", { name: "Save" });
    expect(save).toBeDisabled();
    await userEvent.selectOptions(screen.getByLabelText("Referral"), "requested");
    await userEvent.click(save);
    await waitFor(() => expect(sent).toEqual([{ method: "PATCH", path: "/api/applications/a1/contacts/c1", body: { referral_status: "requested" } }]));
    expect(await screen.findByText("Saved.")).toBeInTheDocument();
  });

  it("saves a contact's own follow-up interval, and clears it with an empty box", async () => {
    setUp([linked({ followup_interval_days: 3 })]);
    renderTab();
    const box = await screen.findByLabelText("Follow up every (days)");
    expect(box).toHaveValue(3);
    await userEvent.clear(box);
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(sent).toEqual([{ method: "PATCH", path: "/api/applications/a1/contacts/c1", body: { followup_interval_days: null } }]));
  });

  it("unlinks a contact and keeps the person", async () => {
    setUp([linked()]);
    renderTab();
    await userEvent.click(await screen.findByRole("button", { name: "Unlink" }));
    expect(await screen.findByText("No linked contacts yet")).toBeInTheDocument();
    expect(sent).toEqual([{ method: "DELETE", path: "/api/applications/a1/contacts/c1", body: undefined }]);
  });

  it("links an existing contact, leaving out people already linked", async () => {
    setUp([linked()], [person("c1", "Asha Rao"), person("c2", "Ben Hall")]);
    renderTab();
    await userEvent.click(await screen.findByRole("button", { name: "Link existing contact" }));
    const dialog = await screen.findByRole("dialog");
    expect(await within(dialog).findByRole("button", { name: "Link Ben Hall" })).toBeInTheDocument();
    expect(within(dialog).queryByRole("button", { name: "Link Asha Rao" })).toBeNull();
    await userEvent.click(within(dialog).getByRole("button", { name: "Link Ben Hall" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(sent[0]).toMatchObject({ method: "POST", path: "/api/applications/a1/contacts/c2" });
    expect(screen.getByRole("link", { name: "Ben Hall" })).toBeInTheDocument();
  });

  it("creates a new contact and links it in one step, starting from the application's company", async () => {
    setUp([]);
    renderTab();
    await userEvent.click(await screen.findByRole("button", { name: "New contact" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByLabelText("Company")).toHaveValue("Acme");
    await userEvent.type(within(dialog).getByLabelText(/Name/), "Dev Patel");
    await userEvent.click(within(dialog).getByRole("button", { name: "Add and link" }));
    await waitFor(() => expect(sent.map((s) => `${s.method} ${s.path}`)).toEqual(["POST /api/contacts", "POST /api/applications/a1/contacts/c9"]));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("says what happened when the contact was created but linking failed", async () => {
    setUp([]);
    renderTab();
    await userEvent.click(await screen.findByRole("button", { name: "New contact" }));
    const dialog = await screen.findByRole("dialog");
    await userEvent.type(within(dialog).getByLabelText(/Name/), "Dev Patel");
    const mocked = globalThis.fetch as unknown as ReturnType<typeof vi.fn>;
    const post = mocked.getMockImplementation() as (url: string, init?: { method?: string; body?: string }) => Promise<unknown>;
    let first = true;
    mocked.mockImplementation(async (url: string, init?: { method?: string; body?: string }) => {
      if (!first && init?.method === "POST") return { ok: false, status: 500, json: async () => ({ title: "Server error", detail: "Boom" }) };
      if (init?.method === "POST") first = false;
      return post(url, init);
    });
    await userEvent.click(within(dialog).getByRole("button", { name: "Add and link" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(/was added, but linking failed/);
  });
});
