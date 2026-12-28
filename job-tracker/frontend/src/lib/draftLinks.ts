/**
 * Links that open a message for the owner to send by hand (FR-23..25). The app never sends anything: each
 * link opens another site with the text filled in, and the owner presses its send button.
 */

/** Longest address that is safe to open in a browser; longer text falls back to Copy. */
export const MAX_LINK = 2000;

export function splitEmail(text: string): { subject: string; body: string } {
  const found = /^\s*subject:[ \t]*(.*)\r?\n+/i.exec(text);
  if (!found) return { subject: "", body: text.trim() };
  return { subject: found[1].trim(), body: text.slice(found[0].length).trim() };
}

export const joinEmail = (subject: string, body: string) => `Subject: ${subject.trim()}\n\n${body.trim()}`;

/** Gmail's compose window with the recipient, subject and body filled in; null when it would be too long. */
export function gmailUrl(to: string | null | undefined, subject: string, body: string): string | null {
  const q = new URLSearchParams({ view: "cm", fs: "1", ...(to ? { to } : {}), su: subject, body });
  // URLSearchParams writes a space as "+", which Gmail shows literally in some fields.
  const url = `https://mail.google.com/mail/?${q.toString().replace(/\+/g, "%20")}`;
  return url.length <= MAX_LINK ? url : null;
}

/** WhatsApp's chat with this number and the text filled in; null without a usable number or when too long. */
export function whatsappUrl(phone: string | null | undefined, text: string): string | null {
  const digits = (phone ?? "").replace(/\D/g, "");
  if (digits.length < 8) return null;
  const url = `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
  return url.length <= MAX_LINK ? url : null;
}

/** The contact's LinkedIn profile, only when it is a real https link on linkedin.com. */
export function linkedinProfile(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const url = new URL(raw.trim());
    const host = url.hostname.toLowerCase();
    return url.protocol === "https:" && (host === "linkedin.com" || host.endsWith(".linkedin.com")) ? url.href : null;
  } catch {
    return null;
  }
}
