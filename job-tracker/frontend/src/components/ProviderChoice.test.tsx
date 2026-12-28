import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AiRequestDialog } from "./AiRequestDialog";

const GEMINI = { name: "gemini", label: "Gemini (Google)", external: true, requires_handoff: false };
const CLAUDE = { name: "claude_handoff", label: "Claude (copy and paste)", external: false, requires_handoff: true };

let calls: Array<{ url: string; method: string; body: Record<string, unknown> | null }>;
let providers: { default: string; providers: typeof GEMINI[]; paused: unknown[] };
let draftReply: "ok" | "quota";

const previewFor = (name: string | undefined) => {
  const p = (name ?? providers.default) === "claude_handoff" ? CLAUDE : GEMINI;
  return {
    provider: p, sources: [],
    items: [{ id: "S5-1", source: 5, label: "x", date: null, contact_name: null, most_recent: false, excerpt: "e", text: "t", include: true, edited: false }],
    prompt: `PROMPT FOR ${p.name}`, prompt_sha256: `hash-${p.name}`, masking: { enabled: true, counts: {}, note: "n" },
  };
};

function setUp() {
  calls = [];
  draftReply = "ok";
  providers = { default: "gemini", providers: [GEMINI, CLAUDE], paused: [] };
  const meta = document.createElement("meta");
  meta.name = "preppilot-token";
  meta.content = "tok";
  document.head.append(meta);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: { method?: string; body?: string }) => {
      const body = init?.body ? (JSON.parse(init.body) as Record<string, unknown>) : null;
      calls.push({ url, method: init?.method ?? "GET", body });
      const ok = (data: unknown, status = 200) => ({ ok: true, status, json: async () => data });
      if (url === "/api/ai/providers") return ok(providers);
      if (url === "/api/ai/context-preview") return ok(previewFor(body?.provider as string | undefined));
      if (url === "/api/ai/drafts") {
        if (body?.provider === "claude_handoff") {
          return ok({ draft: { id: "d2", kind: "summary", channel: null, provider: "claude_handoff", state: "generated", text: "", waiting_for_reply: true, check: null }, handoff_required: true, prompt: "PROMPT FOR claude_handoff", open_url: "https://claude.ai/new" }, 201);
        }
        if (draftReply === "quota") {
          providers = { default: "claude_handoff", providers: [CLAUDE], paused: [{ name: "gemini", label: "Gemini (Google)", reason: "Google's quota for today is used up.", until: "2026-12-30T10:00:00Z" }] };
          return { ok: false, status: 503, json: async () => ({ title: "Service Unavailable", detail: "The provider has no capacity right now.", fallback: "claude_handoff" }) };
        }
        return ok({ draft: { id: "d1", kind: "summary", channel: null, provider: "gemini", state: "generated", text: "Summary from Gemini.", waiting_for_reply: false, check: { flags: [], placeholders: [], blocks_compose: false } } }, 201);
      }
      return ok({});
    }),
  );
}

function renderDialog(onUse = vi.fn(async () => undefined)) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <AiRequestDialog title="Summarise this entry" base={{ kind: "summary", communication_id: "m1" }} useLabel="Save it" onUse={onUse} onClose={() => undefined} />
    </QueryClientProvider>,
  );
  return onUse;
}

beforeEach(() => {
  document.head.querySelectorAll("meta[name=preppilot-token]").forEach((m) => m.remove());
});

describe("choosing a provider", () => {
  it("offers each provider that is on, names the receiver on the button, and sends the choice", async () => {
    setUp();
    renderDialog();
    const dialog = await screen.findByRole("dialog");
    expect(await within(dialog).findByRole("radio", { name: "Gemini (Google)" })).toBeChecked();
    expect(within(dialog).getByRole("radio", { name: "Claude (copy and paste)" })).not.toBeChecked();
    expect(await within(dialog).findByDisplayValue("PROMPT FOR gemini")).toBeInTheDocument();
    expect(within(dialog).getByText(/goes to Gemini \(Google\)/)).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Approve and send to Gemini (Google)" })).toBeEnabled();
    await userEvent.click(within(dialog).getByRole("radio", { name: "Claude (copy and paste)" }));
    expect(await within(dialog).findByDisplayValue("PROMPT FOR claude_handoff")).toBeInTheDocument();
    expect(calls.filter((c) => c.url === "/api/ai/context-preview").at(-1)?.body).toMatchObject({ provider: "claude_handoff" });
    expect(within(dialog).getByRole("button", { name: "Approve and continue with Claude (copy and paste)" })).toBeInTheDocument();
  });

  it("shows no choice when only the hand-off is on", async () => {
    setUp();
    providers = { default: "claude_handoff", providers: [CLAUDE], paused: [] };
    renderDialog();
    await screen.findByDisplayValue("PROMPT FOR claude_handoff");
    expect(screen.queryByRole("radio")).not.toBeInTheDocument();
  });

  it("goes straight to the reply when Gemini answers, with no paste step, and sends nothing before approval", async () => {
    setUp();
    const onUse = renderDialog();
    await screen.findByDisplayValue("PROMPT FOR gemini");
    expect(calls.some((c) => c.url === "/api/ai/drafts")).toBe(false);
    await userEvent.click(screen.getByRole("button", { name: "Approve and send to Gemini (Google)" }));
    const reply = await screen.findByLabelText("Reply (you can edit it)");
    expect(reply).toHaveValue("Summary from Gemini.");
    expect(screen.queryByLabelText("Paste Claude's reply here")).not.toBeInTheDocument();
    expect(calls.find((c) => c.url === "/api/ai/drafts")?.body).toMatchObject({ approved: true, prompt_sha256: "hash-gemini" });
    expect(calls.find((c) => c.url === "/api/ai/drafts")?.body).not.toHaveProperty("provider");
    await userEvent.click(screen.getByRole("button", { name: "Save it" }));
    await waitFor(() => expect(onUse).toHaveBeenCalled());
  });

  it("when Gemini cannot answer, keeps nothing, offers Claude, and needs a fresh approval", async () => {
    setUp();
    draftReply = "quota";
    renderDialog();
    await screen.findByDisplayValue("PROMPT FOR gemini");
    await userEvent.click(screen.getByRole("button", { name: "Approve and send to Gemini (Google)" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Nothing was sent or kept.");
    expect(await screen.findByText(/Gemini \(Google\) is switched off until/)).toBeInTheDocument();
    const drafts = () => calls.filter((c) => c.url === "/api/ai/drafts").length;
    expect(drafts()).toBe(1);
    await userEvent.click(screen.getByRole("button", { name: "Use Claude (copy and paste) instead" }));
    expect(await screen.findByDisplayValue("PROMPT FOR claude_handoff")).toBeInTheDocument();
    expect(drafts()).toBe(1); // choosing the hand-off approved nothing
    await userEvent.click(screen.getByRole("button", { name: "Approve and continue with Claude (copy and paste)" }));
    expect(await screen.findByRole("button", { name: "Copy prompt for Claude" })).toBeInTheDocument();
    expect(calls.filter((c) => c.url === "/api/ai/drafts").at(-1)?.body).toMatchObject({ provider: "claude_handoff", approved: true, prompt_sha256: "hash-claude_handoff" });
  });
});
