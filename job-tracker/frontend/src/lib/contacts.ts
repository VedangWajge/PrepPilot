/** Contact types, and the referral and connection statuses on an application link (spec 6.2). */
export const CONTACT_TYPES = [
  { value: "recruiter", label: "Recruiter" },
  { value: "hr", label: "HR" },
  { value: "employee", label: "Employee" },
  { value: "hiring_manager", label: "Hiring manager" },
  { value: "referral_connection", label: "Referral connection" },
] as const;

export const REFERRAL_STATUSES = [
  { value: "none", label: "No referral" },
  { value: "requested", label: "Requested" },
  { value: "agreed", label: "Agreed" },
  { value: "submitted", label: "Submitted" },
  { value: "declined", label: "Declined" },
] as const;

export const CONNECTION_STATUSES = [
  { value: "none", label: "Not connected" },
  { value: "requested", label: "Requested" },
  { value: "connected", label: "Connected" },
] as const;

const labelIn = (list: ReadonlyArray<{ value: string; label: string }>) => (value: string | null | undefined) =>
  list.find((x) => x.value === value)?.label ?? "";

export const contactTypeLabel = labelIn(CONTACT_TYPES);
export const referralLabel = labelIn(REFERRAL_STATUSES);
export const connectionLabel = labelIn(CONNECTION_STATUSES);

