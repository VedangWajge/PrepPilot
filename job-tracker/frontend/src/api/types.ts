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
  /** Who is signed in. Only on the hosted site. */
  user?: { name: string; email: string | null; is_admin: boolean } | null;
  invite_only?: boolean;
  /** What the "Get started" card needs. Only on the hosted site. */
  onboarding?: { copy_url: string | null; sheet_set: boolean; dismissed: boolean };
  hosted?: boolean;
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
  next_followup_on: string | null; // the Sheet's column M; the edit form changes this one
  /** What decides the next reminder: the app's follow-ups once it has any, else column M. */
  followup_due_on: string | null;
  /** A follow-up is paused after a reply and waits for review. */
  reply_received: boolean;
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

export interface Suggestion {
  id: string;
  field: string;
  app_value: string | null;
  sheet_value: string | null;
  sheet_app_id: string;
  created_at: string;
}

export interface ActivityEntry {
  id: string;
  type: string;
  actor: string;
  payload: Record<string, unknown> | null;
  occurred_at: string;
}

/** A contact linked to an application, as the application's own detail lists them (no phone, spec Q10). */
export interface LinkedContact {
  link_id: string;
  contact_id: string;
  name: string;
  email: string | null;
  linkedin_url: string | null;
  company: string | null;
  designation: string | null;
  contact_type: string | null;
  role_on_application: string | null;
  referral_status: string;
  connection_status: string;
  followup_interval_days: number | null;
  last_communication_at: string | null;
}

export interface CommunicationSummary {
  id: string;
  text: string;
  provider: string;
  state: string;
  approved_at: string | null;
}

/** One logged message or call. `original_text` is exactly what was saved and never changes. */
export interface CommunicationEntry {
  id: string;
  application_id: string | null;
  contact_id: string | null;
  contact_name: string | null;
  channel: string;
  direction: string;
  source: string;
  occurred_at: string;
  original_text: string;
  corrects_id: string | null;
  summaries: CommunicationSummary[];
}

/** One scheduled, paused, done or cancelled follow-up (spec 6.2). `display_state` adds due and overdue. */
export interface FollowupItem {
  id: string;
  application_id: string;
  company: string;
  role: string | null;
  application_status: string | null;
  application_contact_id: string | null;
  contact_id: string | null;
  contact_name: string | null;
  due_on: string;
  interval_days: number;
  state: "scheduled" | "paused_reply_received" | "done" | "cancelled";
  display_state: "scheduled" | "due" | "overdue" | "paused_reply_received" | "done" | "cancelled";
  overdue_days: number;
  channel_used: string | null;
  completed_at: string | null;
  communication_id: string | null;
  created_at: string;
}

/** What GET /api/applications/{id} and every write call return. */
export interface ApplicationDetail extends ApplicationSummary {
  legacy_contact: string | null;
  sheet_notes: string | null;
  notes_long: string | null;
  job_description: string | null;
  sheet_synced_at: string | null;
  created_at: string;
  suggestions: Suggestion[];
  activity: ActivityEntry[];
  contacts: LinkedContact[];
  communications: CommunicationEntry[];
  followups: FollowupItem[];
  followup_interval_days: number | null;
}

/** One field that changed on the server since the screen loaded (a 409 from PATCH or status). */
export interface FieldConflict {
  field: string;
  expected: string | null;
  current: string | null;
}

/** What GET /api/dashboard returns (spec 9, FR-9). Lists hold at most 20 rows; `total` is the whole count. */
export interface DashboardApps {
  total: number;
  items: ApplicationSummary[];
}

export interface DashboardActivity {
  id: string;
  type: string;
  actor: string;
  payload: Record<string, unknown> | null;
  occurred_at: string;
  application_id: string | null;
  company: string | null;
  role: string | null;
}

export interface Dashboard {
  today: string;
  total: number;
  added_this_week: number;
  by_status: Array<{ status: string; count: number }>;
  other_status: number;
  followups: DashboardApps & { due_today: number; overdue: number };
  upcoming: DashboardApps;
  needs_review: DashboardApps;
  reply_received: DashboardApps;
  recent_activity: DashboardActivity[];
}

export interface ContactSummary {
  id: string;
  name: string;
  email: string | null;
  company: string | null;
  designation: string | null;
  contact_type: string | null;
  linkedin_url: string | null;
  linked_applications: number;
}

export interface ContactList {
  total: number;
  items: ContactSummary[];
}

export interface ContactLinkedApplication {
  link_id: string;
  application_id: string;
  company: string;
  role: string | null;
  status: string | null;
  role_on_application: string | null;
  referral_status: string;
  connection_status: string;
  last_communication_at: string | null;
}

/** GET /api/contacts/{id}. The phone number comes only from this call (spec Q10). */
export interface ContactDetail {
  id: string;
  name: string;
  email: string | null;
  phone_e164: string | null;
  linkedin_url: string | null;
  company: string | null;
  designation: string | null;
  contact_type: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
  applications: ContactLinkedApplication[];
  activity: Array<ActivityEntry & { application_id: string | null }>;
  communications: CommunicationEntry[];
}
