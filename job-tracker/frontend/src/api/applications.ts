import { api } from "./client";
import type { ApplicationDetail } from "./types";

/** The calls the side panel makes. Each returns the application as it is after the change. */

const base = (id: string) => `/api/applications/${encodeURIComponent(id)}`;

export const getApplication = (id: string) => api<ApplicationDetail>(base(id));

export const editApplication = (
  id: string,
  changes: Record<string, { expected: string | null; value: string | null }>,
) => api<ApplicationDetail>(base(id), { method: "PATCH", body: { changes } });

export const changeStatus = (id: string, expected: string | null, value: string, confirm: boolean) =>
  api<ApplicationDetail>(`${base(id)}/status`, { method: "POST", body: { expected, value, confirm } });

export const clearReview = (id: string) => api<ApplicationDetail>(`${base(id)}/review:clear`, { method: "POST" });

export const acceptSuggestion = (id: string, suggestionId: string, confirm: boolean) =>
  api<ApplicationDetail>(`${base(id)}/suggestions/${encodeURIComponent(suggestionId)}/accept`, {
    method: "POST",
    body: { confirm },
  });

export const dismissSuggestion = (id: string, suggestionId: string) =>
  api<ApplicationDetail>(`${base(id)}/suggestions/${encodeURIComponent(suggestionId)}/dismiss`, {
    method: "POST",
  });

export interface NewApplication {
  company: string;
  role: string;
  status?: string;
  location?: string | null;
  job_link?: string | null;
  applied_on?: string | null;
}

export const createApplication = (body: NewApplication) =>
  api<ApplicationDetail>("/api/applications", { method: "POST", body });
