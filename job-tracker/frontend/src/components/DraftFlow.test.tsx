import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ContactDetail, FollowupItem } from "../api/types";
import { DraftFlow } from "./DraftFlow";

const item = (over: Partial<FollowupItem> = {}): FollowupItem => ({
  id: "f1", application_id: "a1", company: "Acme", role: "SDE", application_status: "Applied", application_contact_id: "l1",
  contact_id: "c1", contact_name: "Asha Rao", due_on: "2026-12-20", interval_days: 7, state: "scheduled", display_state: "due",
  overdue_days: 0, channel_used: null, completed_at: null, communication_id: null, created_at: "2026-12-01T00:00:00Z", ...over,
});

const person = (over: Partial<ContactDetail> = {}): ContactDetail => ({
  id: "c1", name: "Asha Rao", email: "asha@acme.example", phone_e164: "+15550100123", linkedin_url: "https://www.linkedin.com/in/asha-rao",
  company: null, designation: null, contact_type: null, notes: null, created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z",
  applications: [], activity: [], communications: [], ...over,
});

let calls: Array<{ url: string; method: string; body: Record<string, unknown> | null }>;
let contact: ContactDetail;
let reply: string;

function setUp(c: ContactDetail, text: string) {
  calls = [];
  contact = c;
  reply = text;
  const meta = document.createElement("meta");
  meta.name = "preppilot-token";
  meta.content = "tok";
  document.head.append(meta);
  Object.assign(navigator, { clipboard: { writeText: vi.fn(async () => undefined) } });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: { method?: string; body?: string }) => {
      const body = init?.body ? (JSON.parse(init.body) as Record<string, unknown>) : null;
      calls.push({ url, method: init?.method ?? "GET", body });
      const ok = (data: unknown, status = 200) => ({ ok: true, status, json: async () => data });
      if (url === "/api/ai/context-preview") {
        return ok({
          provider: { name: "claude_handoff", label: "Claude (copy and paste)", external: true, requires_handoff: true },
          sources: [], items: [{ id: "S5-1", source: 5, label: "x", date: null, contact_name: null, most_recent: false, excerpt: "e", text: "t", include: true, edited: false }],
          prompt: "PROMPT", prompt_sha256: "h", masking: { enabled: true, counts: {}, note: "n" },
        });
      }
      if (url === "/api/ai/drafts" && init?.method === "POST") {
        return ok({ draft: { id: "d1", kind: "followup", channel: body?.channel, provider: "claude_handoff", state: "generated", text: "", waiting_for_reply: true, check: null }, handoff_required: true, prompt: "PROMPT", open_url: "https://claude.ai/new" }, 201);
      }
      if (url === "/api/ai/drafts/d1/handoff-response") {
        return ok({ draft: null, id: "d1", kind: "followup", channel: "x", provider: "claude_handoff", state: "generated", text: reply, waiting_for_reply: false, check: { flags: [], placeholders: [], blocks_compose: false } });
      }
      if (url === "/api/ai/drafts/d1" && init?.method === "PATCH") return ok({});
      if (url === "/api/contacts/c1") return ok(contact);
      return ok({});
    }),
  );
}

function renderFlow(over: Partial<FollowupItem> = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <DraftFlow item={item(over)} onClose={() => undefined} />
    </QueryClientProvider>,
  );
}

async function toResult(channel: "Email" | "LinkedIn message" | "WhatsApp message") {
  await userEvent.click(screen.getByRole("radio", { name: new RegExp(`^${channel}`) }));
  await userEvent.click(screen.getByRole("button", { name: "Continue" }));
  const dialog = await screen.findByRole("dialog");
  await within(dialog).findByDisplayValue("PROMPT");
  await userEvent.click(within(dialog).getByRole("button", { name: /^Approve and continue/ }));
  await userEvent.type(await within(dialog).findByLabelText("Paste Claude's reply here"), "x");
  await userEvent.click(within(dialog).getByRole("button", { name: "Use this reply" }));
}

beforeEach(() => {
  document.head.querySelectorAll("meta[name=preppilot-token]").forEach((m) => m.remove());
});

describe("writing a follow-up", () => {
  it("makes the owner choose exactly one channel, and asks the AI for that channel only", async () => {
    setUp(person(), "Subject: Hi\n\nBody");
    renderFlow();
    expect(screen.getAllByRole("radio")).toHaveLength(3);
    expect(screen.getByRole("radio", { name: /^Email/ })).toBeChecked();
    await userEvent.click(screen.getByRole("radio", { name: /^WhatsApp/ }));
    await userEvent.click(screen.getByRole("button", { name: "Continue" }));
    await waitFor(() => expect(calls.find((c) => c.url === "/api/ai/context-preview")?.body).toMatchObject({ kind: "followup", followup_id: "f1", channel: "whatsapp" }));
  });

  it("email: separate subject and body, Open in Gmail with the recipient filled in, and Copy", async () => {
    setUp(person(), "Subject: Following up\n\nHi Asha,\nThanks for your time.");
    renderFlow();
    await toResult("Email");
    expect(await screen.findByLabelText("Subject")).toHaveValue("Following up");
    expect(screen.getByLabelText(/^Body/)).toHaveValue("Hi Asha,\nThanks for your time.");
    const link = await screen.findByRole("link", { name: /Open in Gmail/ });
    const url = new URL(link.getAttribute("href")!);
    expect(url.origin).toBe("https://mail.google.com");
    expect(url.searchParams.get("to")).toBe("asha@acme.example");
    expect(url.searchParams.get("su")).toBe("Following up");
    expect(url.searchParams.get("body")).toBe("Hi Asha,\nThanks for your time.");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
    await userEvent.click(screen.getByRole("button", { name: "Copy body" }));
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith("Hi Asha,\nThanks for your time.");
    expect(await screen.findByText("Body copied.")).toBeInTheDocument();
  });

  it("email: a body too long for a link offers Copy only", async () => {
    setUp(person(), `Subject: Long\n\n${"word ".repeat(500)}`);
    renderFlow();
    await toResult("Email");
    expect(await screen.findByText(/too long for a Gmail link/)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Open in Gmail/ })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Open in Gmail" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Copy body" })).toBeEnabled();
  });

  it("LinkedIn: Copy and Open profile, and no profile means only Copy", async () => {
    setUp(person(), "Hi Asha, following up on my application.");
    const view = renderFlow();
    await toResult("LinkedIn message");
    const open = await screen.findByRole("link", { name: /Open profile/ });
    expect(open).toHaveAttribute("href", "https://www.linkedin.com/in/asha-rao");
    expect(open).toHaveAttribute("rel", "noopener noreferrer");
    expect(screen.getByRole("button", { name: "Copy message" })).toBeEnabled();
    view.unmount();

    setUp(person({ linkedin_url: null }), "Hi Asha.");
    renderFlow();
    await toResult("LinkedIn message");
    expect(await screen.findByText(/No LinkedIn profile is saved/)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Open profile/ })).not.toBeInTheDocument();
  });

  it("WhatsApp: Open chat uses the digits of the number, and is disabled without one", async () => {
    setUp(person(), "Hi Asha & thanks");
    const view = renderFlow();
    await toResult("WhatsApp message");
    const open = await screen.findByRole("link", { name: /Open chat/ });
    expect(open).toHaveAttribute("href", "https://wa.me/15550100123?text=Hi%20Asha%20%26%20thanks");
    view.unmount();

    setUp(person({ phone_e164: null }), "Hi Asha.");
    renderFlow();
    await toResult("WhatsApp message");
    expect(await screen.findByText(/No phone number is saved/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Open chat" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Copy message" })).toBeEnabled();
  });

  it("blocks copying and opening while a placeholder is left", async () => {
    setUp(person(), "Subject: Hi\n\nI can start on [[fill: date]].");
    renderFlow();
    await toResult("Email");
    expect(await screen.findByRole("alert")).toHaveTextContent("placeholders");
    expect(screen.getByRole("button", { name: "Copy body" })).toBeDisabled();
    expect(screen.queryByRole("link", { name: /Open in Gmail/ })).not.toBeInTheDocument();
    await userEvent.clear(screen.getByLabelText(/^Body/));
    await userEvent.type(screen.getByLabelText(/^Body/), "I can start on Monday.");
    expect(await screen.findByRole("link", { name: /Open in Gmail/ })).toBeInTheDocument();
  });

  it("blocks copying while a hidden-detail token is left in the text, until it is replaced", async () => {
    setUp(person(), "Hi Asha. Regards, <SENDER_1>");
    renderFlow();
    await toResult("LinkedIn message");
    expect(await screen.findByRole("alert")).toHaveTextContent("<SENDER_1>");
    expect(screen.getByRole("button", { name: "Copy message" })).toBeDisabled();
    const box = screen.getByLabelText(/^Message/);
    await userEvent.clear(box);
    await userEvent.type(box, "Hi Asha. Regards, Dev");
    expect(screen.getByRole("button", { name: "Copy message" })).toBeEnabled();
  });

  it("keeps the owner's edit with the draft when copying, and says it sends nothing", async () => {
    setUp(person(), "Hi Asha.");
    renderFlow();
    await toResult("LinkedIn message");
    await userEvent.type(await screen.findByLabelText(/^Message/), " Thanks!");
    await userEvent.click(screen.getByRole("button", { name: "Copy message" }));
    await waitFor(() => expect(calls.find((c) => c.method === "PATCH")?.body).toEqual({ text: "Hi Asha. Thanks!" }));
    expect(screen.getByText(/This app sends nothing/)).toBeInTheDocument();
  });
});
