import type { ActivityEntry } from "../../api/types";
import { channelLabel } from "../../lib/communications";
import { formatDate } from "../../lib/format";
import { displayValue as show, fieldLabel } from "./fields";

function change(field: string, from: unknown, to: unknown): string {
  return `${fieldLabel(field)}: ${show(field, from)} → ${show(field, to)}`;
}

/** One plain-language line for each kind of activity entry. Unknown kinds still read sensibly. */
export function describeActivity(entry: ActivityEntry): string {
  const p = entry.payload ?? {};
  switch (entry.type) {
    case "created":
      return "Added in the app";
    case "imported_from_sheet":
      return "Brought in from the Sheet";
    case "sheet_row_linked":
      return "A Sheet row for the same job was linked to this application";
    case "possible_duplicate":
      return "Flagged as a possible duplicate";
    case "status_changed":
      return change("status", p.from, p.to);
    case "edited": {
      const changes = (p.changes ?? {}) as Record<string, { from?: unknown; to?: unknown }>;
      const lines = Object.entries(changes).map(([f, c]) => change(f, c.from, c.to));
      return lines.length ? `Edited. ${lines.join("; ")}` : "Edited";
    }
    case "sheet_change_applied":
      return `The Sheet changed. ${change(String(p.field), p.from, p.to)}`;
    case "sheet_change_suggested":
      return `The Sheet suggested a change. ${fieldLabel(String(p.field))}: ${show(String(p.field), p.app_value)} → ${show(String(p.field), p.sheet_value)}`;
    case "suggestion_accepted":
      return `Accepted the Sheet's ${fieldLabel(String(p.field)).toLowerCase()}`;
    case "suggestion_dismissed":
      return `Kept your ${fieldLabel(String(p.field)).toLowerCase()}, not the Sheet's`;
    case "review_flagged":
      return `Marked as needing review${p.reason ? `: ${String(p.reason)}` : ""}`;
    case "review_cleared":
      return "Review cleared";
    case "communication_logged": {
      const channel = channelLabel(String(p.channel ?? "other")).toLowerCase();
      const way = p.direction === "outbound" ? "sent" : p.direction === "inbound" ? "received" : "";
      return `${p.correction ? "Logged a correction: " : "Logged "}${channel}${way ? `, ${way}` : ""}`;
    }
    case "followup_scheduled":
      return `Follow-up scheduled for ${formatDate(String(p.due_on))}`;
    case "followup_rescheduled":
      return `Follow-up moved from ${formatDate(String(p.from))} to ${formatDate(String(p.to))}`;
    case "followup_completed":
      return `Follow-up done${p.channel ? ` by ${channelLabel(String(p.channel)).toLowerCase()}` : ""}${p.next_due_on ? `; next on ${formatDate(String(p.next_due_on))}` : ""}`;
    case "followup_cancelled":
      if (p.reason === "overdue_cleared") return `Overdue follow-up cleared (was due ${formatDate(String(p.due_on))})`;
      return p.reason === "contact_unlinked" ? "Follow-up cancelled because the contact was unlinked" : "Follow-up cancelled";
    case "followup_paused":
      return "Follow-up paused: the contact replied";
    case "followup_resumed":
      return "Follow-up resumed";
    case "followup_interval_changed":
      return p.interval_days ? `Follow-up interval set to ${String(p.interval_days)} days` : "Follow-up interval back to the default";
    case "contact_created":
      return "Contact added";
    case "contact_edited": {
      const fields = Array.isArray(p.fields) ? (p.fields as unknown[]).map((f) => String(f).replace(/_e164$|_url$/, "").replace(/_/g, " ")) : [];
      return fields.length ? `Contact edited: ${fields.join(", ")}` : "Contact edited";
    }
    case "contact_linked":
      return `Linked ${String(p.contact_name ?? "a contact")}`;
    case "contact_unlinked":
      return `Unlinked ${String(p.contact_name ?? "a contact")}`;
    case "contact_link_edited": {
      const fields = Array.isArray(p.fields) ? (p.fields as unknown[]).map((f) => String(f).replace(/_/g, " ")) : [];
      return `${String(p.contact_name ?? "A contact")}: ${fields.join(", ") || "link"} changed`;
    }
    case "removed_from_sheet":
      return "No longer in the Sheet (kept here)";
    case "returned_to_sheet":
      return "Back in the Sheet";
    default:
      return entry.type.replace(/_/g, " ");
  }
}
