import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Preview } from "../api/ai";
import type { CommunicationEntry } from "../api/types";
import { CommunicationLog } from "./CommunicationLog";

const entry = (over: Partial<CommunicationEntry> = {}): CommunicationEntry => ({
  id: "m1", application_id: "a1", contact_id: "c1", contact_name: "Asha Rao", channel: "email", direction: "inbound",
  source: "manual", occurred_at: "2026-12-05T09:00:00Z", original_text: "Please send your resume.", corrects_id: null,
  summaries: [], ...over,
});

const preview = (over: Partial<Preview> = {}): Preview => ({
  provider: { name: "claude_handoff", label: "Claude (copy and paste)", external: true, requires_handoff: true },
  sources: [
    { source: 1, label: "Gmail", available: false, reason: "Gmail isn't connected, by design.", total: 0, included: 0, on: true },
    { source: 5, label: "Follow-ups, referral and replies", available: true, total: 1, included: 1, on: true },
  ],
  items: [{ id: "S5-1", source: 5, label: "Email from <CONTACT_1>", date: "5 Dec 2026", contact_name: "Asha Rao", most_recent: true, excerpt: "Please send your resume.", text: "Please send your resume.", include: true, edited: false }],
  prompt: "MASKED PROMPT TEXT",
  prompt_sha256: "hash-1",
  masking: { enabled: true, counts: { names: 1 }, note: "Masking is not anonymity." },
  ...over,
});

let calls: Array<{ url: string; method: string; body: Record<string, unknown> | null }>;
let replyCheck: { flags: Array<{ kind: string; value: string }>; placeholders: string[]; blocks_compose: boolean };

function setUp() {
  calls = [];
  replyCheck = { flags: [], placeholders: [], blocks_compose: false };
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
        const unmasked = body?.mask === false;
        return ok(preview(unmasked ? { masking: { enabled: false, counts: {}, note: "n", unmasked_warning: { will_send_unmasked: { names: 1 }, needs_confirmation: !body?.confirm_unmasked, text: "Names will be sent as they are." } } } : {}));
      }
      if (url === "/api/ai/drafts") {
        return ok({ draft: { id: "d1", kind: "summary", channel: null, provider: "claude_handoff", state: "generated", text: "", waiting_for_reply: true, check: null }, handoff_required: true, prompt: "MASKED PROMPT TEXT", open_url: "https://claude.ai/new" }, 201);
      }
      if (url === "/api/ai/drafts/d1/handoff-response") {
        return ok({ id: "d1", kind: "summary", channel: null, provider: "claude_handoff", state: "generated", text: "Who: Asha Rao\nNext step: wait.", waiting_for_reply: false, check: replyCheck });
      }
      if (url === "/api/communications/m1/summary") return ok({ id: "s1", communication_id: "m1", text: body?.text, provider: "claude_handoff", state: "pending", approved_at: null }, 201);
      if (url.startsWith("/api/summaries/")) return ok({ id: "s1", communication_id: "m1", text: "x", provider: "claude_handoff", state: "approved", approved_at: null });
      return ok({});
    }),
  );
}

function renderLog(entries: CommunicationEntry[]) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <CommunicationLog entries={entries} applicationId="a1" choices={[]} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const urls = () => calls.map((c) => c.url);

beforeEach(() => {
  document.head.querySelectorAll("meta[name=preppilot-token]").forEach((m) => m.remove());
});

describe("summarising a logged entry", () => {
  it("previews first and sends nothing to a provider until the owner approves", async () => {
    setUp();
    renderLog([entry()]);
    await userEvent.click(screen.getByRole("button", { name: /Summarise the entry/ }));
    const dialog = await screen.findByRole("dialog");
    expect(await within(dialog).findByDisplayValue("MASKED PROMPT TEXT")).toBeInTheDocument();
    expect(within(dialog).getByText(/is not available: Gmail isn't connected/)).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Approve and continue with Claude (copy and paste)" })).toBeEnabled();
    expect(urls()).not.toContain("/api/ai/drafts");
  });

  it("approves the exact previewed prompt, then copies it, takes the pasted reply and saves a pending summary", async () => {
    setUp();
    renderLog([entry()]);
    await userEvent.click(screen.getByRole("button", { name: /Summarise the entry/ }));
    const dialog = await screen.findByRole("dialog");
    await within(dialog).findByDisplayValue("MASKED PROMPT TEXT");
    await userEvent.click(within(dialog).getByRole("button", { name: /^Approve and continue/ }));
    const made = calls.find((c) => c.url === "/api/ai/drafts")!;
    expect(made.body).toMatchObject({ kind: "summary", communication_id: "m1", approved: true, prompt_sha256: "hash-1", mask: true });

    await userEvent.click(await screen.findByRole("button", { name: "Copy prompt for Claude" }));
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith("MASKED PROMPT TEXT");
    expect(await screen.findByText(/Copied\./)).toBeInTheDocument();
    const open = screen.getByRole("link", { name: /Open Claude/ });
    expect(open).toHaveAttribute("href", "https://claude.ai/new");
    expect(open).toHaveAttribute("rel", "noopener noreferrer");

    await userEvent.type(screen.getByLabelText("Paste Claude's reply here"), "Who: <CONTACT_1>");
    await userEvent.click(screen.getByRole("button", { name: "Use this reply" }));
    const reply = await screen.findByLabelText("Reply (you can edit it)");
    expect(reply).toHaveValue("Who: Asha Rao\nNext step: wait.");
    await userEvent.click(screen.getByRole("button", { name: "Save as a pending summary" }));
    await waitFor(() => expect(urls()).toContain("/api/communications/m1/summary"));
    expect(calls.find((c) => c.url === "/api/communications/m1/summary")!.body).toEqual({ draft_id: "d1", text: "Who: Asha Rao\nNext step: wait." });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("sends the owner's choices: an excluded item, an edit, a source off", async () => {
    setUp();
    renderLog([entry()]);
    await userEvent.click(screen.getByRole("button", { name: /Summarise the entry/ }));
    const dialog = await screen.findByRole("dialog");
    await within(dialog).findByDisplayValue("MASKED PROMPT TEXT");
    await userEvent.click(within(dialog).getByRole("checkbox", { name: /Email from <CONTACT_1>/ }));
    await userEvent.click(within(dialog).getByText("Edit what is sent for this item"));
    const box = within(dialog).getByLabelText(/Only the outgoing text changes/);
    await userEvent.clear(box);
    await userEvent.type(box, "Shorter");
    await waitFor(() => {
      const last = calls.filter((c) => c.url === "/api/ai/context-preview").at(-1)!;
      expect(last.body).toMatchObject({ include: { "S5-1": false }, edits: { "S5-1": "Shorter" } });
    });
  });

  it("holds the approval back until sending without masking is confirmed", async () => {
    setUp();
    renderLog([entry()]);
    await userEvent.click(screen.getByRole("button", { name: /Summarise the entry/ }));
    const dialog = await screen.findByRole("dialog");
    await within(dialog).findByDisplayValue("MASKED PROMPT TEXT");
    await userEvent.click(within(dialog).getByRole("checkbox", { name: /Hide names, email addresses and links/ }));
    expect(await within(dialog).findByText("Names will be sent as they are.")).toBeInTheDocument();
    const approve = within(dialog).getByRole("button", { name: /^Approve and continue/ });
    expect(approve).toBeDisabled();
    await userEvent.click(within(dialog).getByRole("checkbox", { name: /I understand/ }));
    await waitFor(() => expect(approve).toBeEnabled());
  });

  it("lists what is not in the records and blocks saving while a placeholder is left", async () => {
    setUp();
    replyCheck = { flags: [{ kind: "date", value: "9 Jan 2027" }], placeholders: ["[[fill: date]]"], blocks_compose: true };
    renderLog([entry()]);
    await userEvent.click(screen.getByRole("button", { name: /Summarise the entry/ }));
    const dialog = await screen.findByRole("dialog");
    await within(dialog).findByDisplayValue("MASKED PROMPT TEXT");
    await userEvent.click(within(dialog).getByRole("button", { name: /^Approve and continue/ }));
    await userEvent.type(await screen.findByLabelText("Paste Claude's reply here"), "x");
    await userEvent.click(screen.getByRole("button", { name: "Use this reply" }));
    expect(await screen.findByText(/date: “9 Jan 2027”/)).toBeInTheDocument();
    const reply = screen.getByLabelText("Reply (you can edit it)");
    await userEvent.clear(reply);
    await userEvent.type(reply, "Call on [[[[fill: date]]");
    expect(screen.getByRole("button", { name: "Save as a pending summary" })).toBeDisabled();
    expect(screen.getByRole("alert")).toHaveTextContent("placeholders");
  });
});

describe("a summary under an entry", () => {
  const withSummary = (state: string) =>
    entry({ summaries: [{ id: "s1", text: "Who: Asha", provider: "claude_handoff", state, approved_at: null }] });

  it("says a pending summary is not used, and approves or rejects it", async () => {
    setUp();
    renderLog([withSummary("pending")]);
    expect(screen.getByText("AI-generated · pending approval")).toBeInTheDocument();
    expect(screen.getByText(/It is not used until you approve it/)).toBeInTheDocument();
    expect(screen.getByText("Please send your resume.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /Approve the summary/ }));
    await waitFor(() => expect(urls()).toContain("/api/summaries/s1:approve"));
    await userEvent.click(screen.getByRole("button", { name: /Reject the summary/ }));
    await waitFor(() => expect(urls()).toContain("/api/summaries/s1:reject"));
  });

  it("edits a pending summary and approves the edited text", async () => {
    setUp();
    renderLog([withSummary("pending")]);
    await userEvent.click(screen.getByRole("button", { name: /Edit the summary/ }));
    const dialog = await screen.findByRole("dialog");
    const box = within(dialog).getByLabelText("Summary");
    await userEvent.clear(box);
    await userEvent.type(box, "Fixed");
    await userEvent.click(within(dialog).getByRole("button", { name: "Save and approve" }));
    await waitFor(() => expect(calls.find((c) => c.url === "/api/summaries/s1:approve")?.body).toEqual({ text: "Fixed" }));
  });

  it("lets an approved summary be taken out of use, and offers nothing on a rejected one", async () => {
    setUp();
    const view = renderLog([withSummary("approved")]);
    expect(screen.queryByRole("button", { name: /Approve the summary/ })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /Stop using the summary/ }));
    await waitFor(() => expect(urls()).toContain("/api/summaries/s1:reject"));
    view.unmount();
    renderLog([withSummary("rejected")]);
    expect(screen.queryByRole("button", { name: /summary of the entry/ })).not.toBeInTheDocument();
  });
});
