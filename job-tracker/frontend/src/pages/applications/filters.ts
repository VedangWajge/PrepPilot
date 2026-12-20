import { isStatus, type Status } from "../../lib/statuses";

/** The columns the backend can sort by (its SortKey list), as shown in the table. */
export const SORT_COLUMNS = [
  "company",
  "role",
  "status",
  "applied_on",
  "next_followup_on",
  "followup_due_on",
  "location",
  "needs_review",
] as const;
export type SortColumn = (typeof SORT_COLUMNS)[number];

export const DEFAULT_SORT = "-applied_on";
export const PAGE_LIMIT = 1000; // the backend's maximum

export interface Filters {
  statuses: Status[];
  q: string;
  review: boolean;
  /** Ghosted applications are hidden unless this is on or Ghosted is picked in the status filter. */
  ghosted: boolean;
  sort: string; // a column, or "-" and a column for descending
}

export function isSortKey(value: string): boolean {
  return (SORT_COLUMNS as readonly string[]).includes(value.replace(/^-/, ""));
}

/** The filters in the page's address, so a reload or a shared link shows the same list. */
export function readFilters(params: URLSearchParams): Filters {
  const sort = params.get("sort") ?? "";
  return {
    statuses: params.getAll("status").filter(isStatus),
    q: (params.get("q") ?? "").slice(0, 200),
    review: params.get("review") === "1",
    ghosted: params.get("ghosted") === "1",
    sort: isSortKey(sort) ? sort : DEFAULT_SORT,
  };
}

export function writeFilters(f: Filters): URLSearchParams {
  const p = new URLSearchParams();
  f.statuses.forEach((s) => p.append("status", s));
  if (f.q) p.set("q", f.q);
  if (f.review) p.set("review", "1");
  if (f.ghosted) p.set("ghosted", "1");
  if (f.sort !== DEFAULT_SORT) p.set("sort", f.sort);
  return p;
}

/** The backend query for GET /api/applications. */
export function apiQuery(f: Filters): string {
  const p = new URLSearchParams();
  f.statuses.forEach((s) => p.append("status", s));
  if (f.q) p.set("q", f.q);
  if (f.review) p.set("needs_review", "true");
  if (hidesGhosted(f)) p.append("exclude_status", GHOSTED);
  p.set("sort", f.sort);
  p.set("limit", String(PAGE_LIMIT));
  return p.toString();
}

export const GHOSTED: Status = "Ghosted";

/** Ghosted rows are left out unless asked for: with the toggle, or by picking a status filter (which says what to show). */
export function hidesGhosted(f: Filters): boolean {
  return !f.ghosted && f.statuses.length === 0;
}

export function hasFilters(f: Filters): boolean {
  return f.statuses.length > 0 || f.q !== "" || f.review;
}

/** Clicking a column: first ascending, then descending, then ascending again. */
export function nextSort(current: string, column: SortColumn): string {
  return current === column ? `-${column}` : column;
}

export function sortState(current: string, column: SortColumn): "ascending" | "descending" | "none" {
  if (current === column) return "ascending";
  if (current === `-${column}`) return "descending";
  return "none";
}
