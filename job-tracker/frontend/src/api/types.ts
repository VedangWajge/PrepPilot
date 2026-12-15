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
