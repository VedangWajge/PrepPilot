/** Dates show as "15 Dec 2026" and relative ("in 2 days"), in the Asia/Kolkata time zone (spec 11.4). */

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Today's date in India as YYYY-MM-DD. */
export function todayInIndia(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(now);
}

function parts(iso: string): [number, number, number] | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

/** "2026-12-15" -> "15 Dec 2026". A missing or unreadable date shows as an empty string. */
export function formatDate(iso: string | null | undefined): string {
  const p = iso ? parts(iso) : null;
  return p ? `${p[2]} ${MONTHS[p[1] - 1]} ${p[0]}` : "";
}

/** Whole days from `today` to `iso` (negative when it is in the past). null if unreadable. */
export function daysFrom(iso: string, today: string): number | null {
  const a = parts(iso);
  const b = parts(today);
  if (!a || !b) return null;
  return Math.round((Date.UTC(a[0], a[1] - 1, a[2]) - Date.UTC(b[0], b[1] - 1, b[2])) / 86_400_000);
}

export function formatRelative(iso: string, today: string = todayInIndia()): string {
  const d = daysFrom(iso, today);
  if (d === null) return "";
  if (d === 0) return "today";
  if (d === 1) return "tomorrow";
  if (d === -1) return "yesterday";
  return d > 0 ? `in ${d} days` : `${-d} days ago`;
}

/** "5 min ago", "3 h ago", "2 days ago": how long since a moment. */
export function formatAgo(iso: string, now: Date = new Date()): string {
  const minutes = Math.max(0, Math.round((now.getTime() - new Date(iso).getTime()) / 60_000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours} h ago`;
  return `${Math.round(hours / 24)} days ago`;
}

/** "15 Dec 2026, 3:42 pm" in India. The backend's times are UTC, with or without a trailing Z. */
export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "";
  const utc = /(Z|[+-]\d{2}:?\d{2})$/.test(iso) ? iso : `${iso}Z`;
  const when = new Date(utc);
  if (Number.isNaN(when.getTime())) return "";
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(when);
  const time = new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  })
    .format(when)
    .replace(/\s?([ap]m)$/i, (_, m: string) => ` ${m.toLowerCase()}`);
  return `${formatDate(day)}, ${time}`;
}

/** Older syncs wrote "(Company not in email – Indeed)" when an email named no company. */
const UNKNOWN_COMPANY = /^\(\s*company not in email\s*[–-]\s*(.*?)\s*\)$/i;

/** What to show for a company. The placeholder reads as "Company unknown (Indeed)"; the stored value is untouched. */
export function companyLabel(company: string | null | undefined): string {
  const name = (company ?? "").trim();
  const m = UNKNOWN_COMPANY.exec(name);
  if (m) return m[1] ? `Company unknown (${m[1]})` : "Company unknown";
  return name || "Company unknown";
}

export function isUnknownCompany(company: string | null | undefined): boolean {
  const name = (company ?? "").trim();
  return !name || UNKNOWN_COMPANY.test(name);
}
