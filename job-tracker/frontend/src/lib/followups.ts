import type { FollowupItem } from "../api/types";

/** An India date (yyyy-mm-dd) some days later. Dates here are plain calendar days, with no time zone. */
export function addDays(iso: string, days: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const when = new Date(Date.UTC(y, m - 1, d + days));
  return when.toISOString().slice(0, 10);
}

/** The words for a follow-up's state. Colour never carries it alone. */
export function followupStateLabel(item: Pick<FollowupItem, "display_state" | "overdue_days">): string {
  switch (item.display_state) {
    case "overdue":
      return `Overdue by ${item.overdue_days} ${item.overdue_days === 1 ? "day" : "days"}`;
    case "due":
      return "Due today";
    case "paused_reply_received":
      return "Reply received: review";
    case "done":
      return "Done";
    case "cancelled":
      return "Cancelled";
    default:
      return "Scheduled";
  }
}

export const isOpen = (item: Pick<FollowupItem, "state">) => item.state === "scheduled" || item.state === "paused_reply_received";
