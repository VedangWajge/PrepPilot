import type { ApplicationDetail } from "../../api/types";
import { formatDate } from "../../lib/format";

/** The fields the side panel edits, in the order they are shown. `kind` picks the input. */
export const EDIT_FIELDS = [
  { key: "company", label: "Company", kind: "text" },
  { key: "role", label: "Job title", kind: "text" },
  { key: "location", label: "Location", kind: "text" },
  { key: "work_mode", label: "Work mode", kind: "text" },
  { key: "source", label: "Source", kind: "text" },
  { key: "job_link", label: "Job link", kind: "text" },
  { key: "applied_on", label: "Applied on", kind: "date" },
  { key: "last_communication_on", label: "Last communication", kind: "date" },
  { key: "next_followup_on", label: "Next follow-up", kind: "date" },
  { key: "resume_label", label: "Resume used", kind: "text" },
  { key: "salary", label: "Salary", kind: "text" },
  { key: "notes_long", label: "Notes", kind: "long" },
  { key: "job_description", label: "Job description", kind: "long" },
] as const;

export type FieldKey = (typeof EDIT_FIELDS)[number]["key"];

/** Names for every field a Sheet suggestion or an activity entry can mention. */
const LABELS: Record<string, string> = {
  ...Object.fromEntries(EDIT_FIELDS.map((f) => [f.key, f.label])),
  status: "Status",
  legacy_contact: "Contact (from the Sheet)",
};

export function fieldLabel(field: string): string {
  return LABELS[field] ?? field.replace(/_/g, " ");
}

/** The value of one editable field as the form shows it: empty text when there is none. */
export function fieldValue(detail: ApplicationDetail, key: FieldKey): string {
  return detail[key] ?? "";
}

/** Statuses that ask "are you sure?" first (the backend asks too, for the same three). */
export const NEEDS_CONFIRMATION: readonly string[] = ["Accepted", "Rejected", "Withdrawn"];

const DATE_FIELDS = new Set(["applied_on", "last_communication_on", "next_followup_on"]);

/** A stored value as people read it: dates as "15 Dec 2026", empty as "empty", long text cut. */
export function displayValue(field: string, value: unknown): string {
  if (value === null || value === undefined || value === "") return "empty";
  const text = String(value);
  if (DATE_FIELDS.has(field)) return formatDate(text);
  return text.length > 80 ? `${text.slice(0, 80)}…` : text;
}
