/**
 * Links from emails and notes render only for http, https and mailto (wa.me links are https).
 * Anything else, such as javascript: or data:, returns null and must be shown as plain text
 * (spec threat T6).
 */
const ALLOWED = new Set(["http:", "https:", "mailto:"]);

export function safeHref(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  return ALLOWED.has(url.protocol) ? url.href : null;
}
