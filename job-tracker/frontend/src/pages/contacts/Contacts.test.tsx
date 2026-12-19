import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../../App";
import type { ContactDetail, ContactSummary } from "../../api/types";

function summary(over: Partial<ContactSummary> = {}): ContactSummary {
  return {
    id: "c1",
    name: "Asha Rao",
    email: "asha@example.com",
    company: "Acme",
    designation: "Recruiter",
    contact_type: "recruiter",
    linkedin_url: null,
    linked_applications: 2,
    ...over,
  };
}

function detail(over: Partial<ContactDetail> = {}): ContactDetail {
  return {
    id: "c1",
    name: "Asha Rao",
    email: "asha@example.com",
    phone_e164: "+15550100123",
    linkedin_url: "https://www.linkedin.com/in/asha-example",
    company: "Acme",
    designation: "Recruiter",
    contact_type: "recruiter",
    notes: "Met at a career fair",
    created_at: "2026-12-01T09:00:00Z",
    updated_at: "2026-12-01T09:00:00Z",
    applications: [
      {
        link_id: "l1",
        application_id: "a1",
        company: "Acme",
        role: "Backend Engineer",
        status: "Applied",
        role_on_application: "Recruiter",
        referral_status: "requested",
        connection_status: "connected",
        last_communication_at: null,
      },
    ],
    activity: [{ id: "x1", type: "contact_created", payload: {}, actor: "me", occurred_at: "2026-12-01T09:00:00Z", application_id: null }],
    communications: [],
    ...over,
  } as ContactDetail;
}

let contacts: ContactSummary[];
let current: ContactDetail | null;
let calls: Array<{ method: string; url: string; body?: unknown }>;
let respond: ((method: string, path: string, body: unknown) => { status: number; body: unknown } | null) | null;

function setUp(list: ContactSummary[], one: ContactDetail | null = null) {
  contacts = list;
  current = one;
  calls = [];
  respond = null;
  const meta = document.createElement("meta");
  meta.name = "preppilot-token";
  meta.content = "tok";
  document.head.append(meta);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: { method?: string; body?: string }) => {
      const method = init?.method ?? "GET";
      const body = init?.body ? JSON.parse(init.body) : undefined;
      calls.push({ method, url, body });
      const [path] = url.split("?");
      const custom = respond?.(method, path, body);
      if (custom) return { ok: custom.status < 400, status: custom.status, json: async () => custom.body };
      if (path === "/api/contacts" && method === "GET") return { ok: true, json: async () => ({ total: contacts.length, items: contacts }) };
      if (path === "/api/contacts/c1" && method === "GET") {
        if (!current) return { ok: false, status: 404, json: async () => ({ title: "Not found", detail: "No such contact." }) };
        return { ok: true, json: async () => current };
      }
      if (path === "/api/contacts/c1" && method === "PATCH") {
        current = { ...current!, ...body } as ContactDetail;
        return { ok: true, json: async () => current };
      }
      if (path === "/api/contacts" && method === "POST") {
        current = detail({ id: "c1", ...body });
        return { ok: true, status: 201, json: async () => current };
      }
      return { ok: false, status: 500, json: async () => ({ title: "Unexpected", detail: `${method} ${url}` }) };
    }),
  );
}

function renderAt(path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <App />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  document.head.querySelectorAll("meta[name=preppilot-token]").forEach((m) => m.remove());
});

describe("the contacts directory", () => {
  it("lists people with a link to each, their type and their application count", async () => {
    setUp([summary(), summary({ id: "c2", name: "Ben Hall", email: null, contact_type: null, linked_applications: 0 })]);
    renderAt("/contacts");
    const link = await screen.findByRole("link", { name: "Asha Rao" });
    expect(link).toHaveAttribute("href", "/contacts/c1");
    expect(screen.getByText("2 contacts")).toBeInTheDocument();
    const row = link.closest("tr")!;
    expect(within(row).getByText("Recruiter", { selector: "td" })).toBeInTheDocument();
    expect(within(row).getByText("2")).toBeInTheDocument();
  });

  it("searches after typing pauses and filters by type, both sent to the server", async () => {
    setUp([summary()]);
    renderAt("/contacts");
    await screen.findByRole("link", { name: "Asha Rao" });
    await userEvent.type(screen.getByRole("searchbox"), "asha");
    await waitFor(() => expect(calls.some((c) => c.url.includes("q=asha"))).toBe(true));
    await userEvent.selectOptions(screen.getByLabelText("Type"), "hr");
    await waitFor(() => expect(calls.some((c) => c.url.includes("q=asha") && c.url.includes("contact_type=hr"))).toBe(true));
  });

  it("says so when nothing matches and offers to clear the filters", async () => {
    setUp([]);
    renderAt("/contacts?q=zzz");
    expect(await screen.findByText("No contacts match")).toBeInTheDocument();
    await userEvent.click(screen.getAllByRole("button", { name: "Clear filters" })[0]);
    await waitFor(() => expect(calls.at(-1)?.url).toBe("/api/contacts?"));
  });

  it("explains an empty directory", async () => {
    setUp([]);
    renderAt("/contacts");
    expect(await screen.findByText("No contacts yet")).toBeInTheDocument();
  });

  it("shows an error with Retry when the list cannot load", async () => {
    setUp([]);
    respond = (m, p) => (p === "/api/contacts" && m === "GET" ? { status: 500, body: { title: "Server error", detail: "Boom" } } : null);
    renderAt("/contacts");
    expect(await screen.findByRole("alert")).toHaveTextContent("Boom");
    expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
  });

  it("adds a contact, sending blanks as null, and opens their page", async () => {
    setUp([]);
    renderAt("/contacts");
    await userEvent.click(await screen.findByRole("button", { name: "Add contact" }));
    const dialog = await screen.findByRole("dialog");
    await userEvent.type(within(dialog).getByLabelText(/Name/), "  Asha Rao ");
    await userEvent.type(within(dialog).getByLabelText("Phone"), "+15550100123");
    await userEvent.click(within(dialog).getByRole("button", { name: "Add contact" }));
    await waitFor(() => expect(calls.find((c) => c.method === "POST")?.body).toMatchObject({ name: "Asha Rao", phone_e164: "+15550100123", email: null, notes: null }));
    expect(await screen.findByRole("heading", { level: 1, name: "Asha Rao" })).toBeInTheDocument();
  });

  it("offers to open the existing contact when the email is already used", async () => {
    setUp([]);
    respond = (m, p) =>
      m === "POST" && p === "/api/contacts"
        ? { status: 409, body: { title: "Conflict", detail: "A contact with this email already exists.", existing_contact_id: "c1", existing_name: "Asha Rao", matched: "email" } }
        : null;
    renderAt("/contacts");
    await userEvent.click(await screen.findByRole("button", { name: "Add contact" }));
    const dialog = await screen.findByRole("dialog");
    await userEvent.type(within(dialog).getByLabelText(/Name/), "Asha R");
    await userEvent.click(within(dialog).getByRole("button", { name: "Add contact" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("already exists");
    current = detail();
    await userEvent.click(within(dialog).getByRole("button", { name: "Open Asha Rao" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Asha Rao" })).toBeInTheDocument();
  });

  it("shows the server's message for a bad phone number and keeps what was typed", async () => {
    setUp([]);
    respond = (m, p) => (m === "POST" && p === "/api/contacts" ? { status: 422, body: { title: "Invalid", detail: "Phone must be in international format." } } : null);
    renderAt("/contacts");
    await userEvent.click(await screen.findByRole("button", { name: "Add contact" }));
    const dialog = await screen.findByRole("dialog");
    await userEvent.type(within(dialog).getByLabelText(/Name/), "Asha");
    await userEvent.type(within(dialog).getByLabelText("Phone"), "12345");
    await userEvent.click(within(dialog).getByRole("button", { name: "Add contact" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("international format");
    expect(within(dialog).getByLabelText("Phone")).toHaveValue("12345");
  });
});

describe("a contact's page", () => {
  it("shows the profile, the linked applications with their link fields, and the history", async () => {
    setUp([], detail());
    renderAt("/contacts/c1");
    expect(await screen.findByRole("heading", { level: 1, name: "Asha Rao" })).toBeInTheDocument();
    expect(screen.getByText("+15550100123")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "asha@example.com" })).toHaveAttribute("href", "mailto:asha@example.com");
    expect(screen.getByRole("link", { name: /Open profile/ })).toHaveAttribute("href", "https://www.linkedin.com/in/asha-example");
    const app = screen.getByRole("link", { name: /Acme.*Backend Engineer/ });
    expect(app).toHaveAttribute("href", "/applications/a1");
    expect(screen.getByText(/Referral: Requested/)).toBeInTheDocument();
    expect(screen.getByText(/Connected/)).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "History" })).toBeInTheDocument();
  });

  it("does not turn an unsafe LinkedIn value into a link", async () => {
    setUp([], detail({ linkedin_url: "javascript:alert(1)" }));
    renderAt("/contacts/c1");
    await screen.findByRole("heading", { level: 1, name: "Asha Rao" });
    expect(screen.queryByRole("link", { name: /Open profile/ })).toBeNull();
  });

  it("saves only the fields that changed", async () => {
    setUp([], detail());
    renderAt("/contacts/c1");
    await userEvent.click(await screen.findByRole("button", { name: "Edit" }));
    const company = screen.getByLabelText("Company");
    await userEvent.clear(company);
    await userEvent.type(company, "Globex");
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(calls.find((c) => c.method === "PATCH")?.body).toEqual({ company: "Globex" }));
    expect(await screen.findByRole("button", { name: "Edit" })).toBeInTheDocument();
  });

  it("says when a contact is not found", async () => {
    setUp([], null);
    renderAt("/contacts/c1");
    expect(await screen.findByText("Contact not found")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /All contacts/ })).toHaveAttribute("href", "/contacts");
  });
});
