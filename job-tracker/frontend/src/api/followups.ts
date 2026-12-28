import { api } from "./client";
import type { CommunicationEntry, FollowupItem } from "./types";

export type FollowupState = "due" | "upcoming" | "paused" | "open" | "history" | "all";

export interface FollowupList {
  today: string;
  total: number;
  items: FollowupItem[];
}

export const listFollowups = (state: FollowupState) => api<FollowupList>(`/api/followups?state=${state}`);

export interface ClearedOverdue {
  cleared: number;
  followups: number;
  sheet_dates: number;
}

/** Cancels every overdue reminder in one step (nothing is deleted). */
export const cancelOverdueFollowups = () => api<ClearedOverdue>("/api/followups:cancel-overdue", { method: "POST" });

export const scheduleFollowup = (applicationId: string, body: { due_on?: string; contact_id?: string }) =>
  api<FollowupItem>(`/api/applications/${encodeURIComponent(applicationId)}/followups`, { method: "POST", body });

export const changeFollowup = (id: string, body: { due_on?: string; interval_days?: number }) =>
  api<FollowupItem>(`/api/followups/${encodeURIComponent(id)}`, { method: "PATCH", body });

export interface CompleteBody {
  channel: string;
  direction: string;
  occurred_at: string;
  /** Sent exactly as typed: it is logged word for word. */
  original_text: string;
  schedule_next: boolean;
  next_due_on?: string;
}

export interface Completed {
  completed: FollowupItem;
  next: FollowupItem | null;
  communication: CommunicationEntry;
}

export const completeFollowup = (id: string, body: CompleteBody) =>
  api<Completed>(`/api/followups/${encodeURIComponent(id)}:complete`, { method: "POST", body });

export const cancelFollowup = (id: string) =>
  api<FollowupItem>(`/api/followups/${encodeURIComponent(id)}:cancel`, { method: "POST" });

export const resumeFollowup = (id: string) =>
  api<FollowupItem>(`/api/followups/${encodeURIComponent(id)}:resume`, { method: "POST" });

/** null clears the override, so the global default applies again. */
export const setApplicationInterval = (applicationId: string, days: number | null) =>
  api<{ application_id: string; followup_interval_days: number | null }>(
    `/api/applications/${encodeURIComponent(applicationId)}/followup-interval`,
    { method: "PUT", body: { interval_days: days } },
  );

export const getFollowupSettings = () => api<{ default_interval_days: number }>("/api/followup-settings");

export const putFollowupSettings = (days: number) =>
  api<{ default_interval_days: number }>("/api/followup-settings", { method: "PUT", body: { default_interval_days: days } });
