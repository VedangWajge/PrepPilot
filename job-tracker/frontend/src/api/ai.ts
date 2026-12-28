import { api } from "./client";
import type { CommunicationSummary } from "./types";

/** What one AI request is built from. The same selection previews, and (once approved) creates the draft. */
export interface Selection {
  kind: "followup" | "summary";
  followup_id?: string;
  application_id?: string;
  contact_id?: string;
  communication_id?: string;
  channel?: "email" | "linkedin" | "whatsapp";
  provider?: string;
  include: Record<string, boolean>;
  sources_off: number[];
  edits: Record<string, string>;
  mask: boolean;
  confirm_unmasked: boolean;
}

export interface PreviewItem {
  id: string;
  source: number;
  label: string;
  date: string | null;
  contact_name: string | null;
  most_recent: boolean;
  excerpt: string;
  /** The text as it will go out, including any edit made in this dialog. */
  text: string;
  include: boolean;
  edited: boolean;
}

export interface PreviewSource {
  source: number;
  label: string;
  available: boolean;
  reason?: string;
  total: number;
  included: number;
  on: boolean;
}

export interface Preview {
  provider: { name: string; label: string; external: boolean; requires_handoff: boolean };
  sources: PreviewSource[];
  items: PreviewItem[];
  prompt: string;
  prompt_sha256: string;
  masking: {
    enabled: boolean;
    counts: Record<string, number>;
    note: string;
    unmasked_warning?: { will_send_unmasked: Record<string, number> | null; needs_confirmation: boolean; text: string };
  };
}

export interface CheckFlag {
  kind: string;
  value: string;
}

export interface Check {
  flags: CheckFlag[];
  placeholders: string[];
  blocks_compose: boolean;
}

export interface Draft {
  id: string;
  kind: string;
  channel: string | null;
  provider: string;
  state: string;
  text: string;
  waiting_for_reply: boolean;
  check: Check | null;
}

export interface Created {
  draft: Draft;
  handoff_required?: boolean;
  prompt?: string;
  open_url?: string;
}

export interface ProviderInfo {
  name: string;
  label: string;
  external: boolean;
  requires_handoff: boolean;
}

export interface Providers {
  default: string;
  providers: ProviderInfo[];
  /** A provider switched off for now, with when it may be used again. */
  paused: Array<{ name: string; label: string; reason: string; until: string }>;
}

export const getProviders = () => api<Providers>("/api/ai/providers");

export interface GeminiStatus {
  key_set: boolean;
  model: string | null;
  terms: { checked_on: string; outcome: "ok" | "not_ok" } | null;
  /** What is still needed before Gemini can be used. */
  missing: string[];
  enabled: boolean;
  paused_until: string | null;
  available: boolean;
  order: string[];
}

export const getGemini = () => api<GeminiStatus>("/api/settings/gemini");
/** The key is sent once and never read back: the API only says whether one is set. */
export const setGeminiKey = (key: string) => api<GeminiStatus>("/api/settings/gemini-key", { method: "POST", body: { key } });
export const clearGeminiKey = () => api<GeminiStatus>("/api/settings/gemini-key", { method: "DELETE" });
export const putGemini = (body: { model?: string; clear_model?: boolean; terms?: { checked_on: string; outcome: "ok" | "not_ok" } }) =>
  api<GeminiStatus>("/api/settings/gemini", { method: "PUT", body });
export const putPreferredProvider = (first: "gemini" | "claude_handoff") =>
  api<GeminiStatus>("/api/settings/ai-provider", { method: "PUT", body: { first } });

export const previewContext = (selection: Selection) =>
  api<Preview>("/api/ai/context-preview", { method: "POST", body: selection });

export const createDraft = (selection: Selection, promptSha256: string) =>
  api<Created>("/api/ai/drafts", {
    method: "POST",
    body: { ...selection, approved: true, prompt_sha256: promptSha256 },
  });

export const sendReply = (draftId: string, text: string) =>
  api<Draft>(`/api/ai/drafts/${encodeURIComponent(draftId)}/handoff-response`, { method: "POST", body: { text } });

const summaryUrl = (id: string, verb: string) => `/api/summaries/${encodeURIComponent(id)}:${verb}`;

export const patchDraft = (draftId: string, text: string) =>
  api<Draft>(`/api/ai/drafts/${encodeURIComponent(draftId)}`, { method: "PATCH", body: { text } });

export const saveSummary = (communicationId: string, draftId: string, text: string) =>
  api<CommunicationSummary>(`/api/communications/${encodeURIComponent(communicationId)}/summary`, {
    method: "POST",
    body: { draft_id: draftId, text },
  });
export const approveSummary = (id: string, text?: string) =>
  api<CommunicationSummary>(summaryUrl(id, "approve"), { method: "POST", body: text === undefined ? undefined : { text } });
export const rejectSummary = (id: string) => api<CommunicationSummary>(summaryUrl(id, "reject"), { method: "POST" });
