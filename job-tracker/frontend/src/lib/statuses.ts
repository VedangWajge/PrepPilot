/** The 14 statuses, in the order of spec 6.3. The backend's app/statuses.py has the same list. */
export const STATUSES = [
  "Wishlist",
  "Applied",
  "Referral Requested",
  "Assessment",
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
