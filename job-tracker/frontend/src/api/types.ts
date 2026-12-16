export interface SyncRun {
  id: string;
  started_at: string;
  finished_at: string | null;
  rows_seen: number;
  created: number;
  updated: number;
  conflicts: Array<Record<string, unknown>>;
  error: string | null;
}

export interface SystemStatus {
  app_version: string;
  google: { connected: boolean; account: string | null; client_configured: boolean };
  sync: { ready: boolean; not_ready_reason: string | null; last_run: SyncRun | null };
}

export interface ApplicationSummary {
  id: string;
  company: string;
  role: string | null;
  location: string | null;
  work_mode: string | null;
  source: string | null;
  job_link: string | null;
  applied_on: string | null;
  status: string | null;
  resume_label: string | null;
  next_followup_on: string | null;
  last_communication_on: string | null;
  salary: string | null;
  needs_review: boolean;
  review_reason: string | null;
  updated_at: string;
  removed_from_sheet_at: string | null;
  pending_suggestions: number;
}

export interface ApplicationList {
  total: number;
  items: ApplicationSummary[];
}
