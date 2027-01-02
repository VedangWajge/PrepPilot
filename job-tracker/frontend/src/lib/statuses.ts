/** The 15 statuses, in the order of spec 6.3. The backend's app/statuses.py has the same list. */
export const STATUSES = [
  "Wishlist",
  "Applied",
  "Referral Requested",
  "Assessment",
  "Assessment Submitted",
  "Shortlisted",
  "Interview Scheduled",
  "Technical Interview",
  "HR Interview",
  "On Hold",
  "Offer",
  "Accepted",
  "Rejected",
  "Withdrawn",
  "Ghosted",
] as const;

export type Status = (typeof STATUSES)[number];

export function isStatus(value: string): value is Status {
  return (STATUSES as readonly string[]).includes(value);
}

/** Statuses where the search is over. The backend's CLOSED (app/followup_rules.py) has the same list. */
export const CLOSED_STATUSES: readonly string[] = ["Accepted", "Rejected", "Withdrawn", "Ghosted"];

export type Tone = "blue" | "violet" | "green" | "red" | "grey";

/** The colour family of a status: where it sits in the search. The label always stays, so colour is never the only cue. */
export function statusTone(status: string | null): Tone {
  switch (status) {
    case "Applied":
    case "Referral Requested":
      return "blue";
    case "Assessment":
    case "Assessment Submitted":
    case "Shortlisted":
    case "Interview Scheduled":
    case "Technical Interview":
    case "HR Interview":
      return "violet";
    case "Offer":
    case "Accepted":
      return "green";
    case "Rejected":
      return "red";
    default:
      return "grey"; // Wishlist, On Hold, Withdrawn, Ghosted
  }
}
