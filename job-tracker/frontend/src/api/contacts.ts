import { api } from "./client";
import type { ApplicationDetail, ContactDetail } from "./types";

/** The fields a contact form sends. An empty string means "none". */
export interface ContactFields {
  name: string;
  email: string;
  phone_e164: string;
  linkedin_url: string;
  company: string;
  designation: string;
  contact_type: string;
  notes: string;
}

const blankToNull = (v: string) => (v.trim() === "" ? null : v.trim());

function body(f: Partial<ContactFields>): Record<string, string | null> {
  const out: Record<string, string | null> = {};
  for (const [key, value] of Object.entries(f)) out[key] = key === "name" ? (value ?? "").trim() : blankToNull(value ?? "");
  return out;
}

export const getContact = (id: string) => api<ContactDetail>(`/api/contacts/${encodeURIComponent(id)}`);

export const createContact = (f: ContactFields) => api<ContactDetail>("/api/contacts", { method: "POST", body: body(f) });

/** Sends only the fields given; the backend changes just those. */
export const editContact = (id: string, f: Partial<ContactFields>) =>
  api<ContactDetail>(`/api/contacts/${encodeURIComponent(id)}`, { method: "PATCH", body: body(f) });

export interface LinkFields {
  role_on_application?: string;
  referral_status?: string;
  connection_status?: string;
  /** null clears this contact's own interval. */
  followup_interval_days?: number | null;
}

const linkBody = (f: LinkFields) => ({ ...f, ...(f.role_on_application !== undefined && { role_on_application: blankToNull(f.role_on_application) }) });
const linkUrl = (appId: string, contactId: string) => `/api/applications/${encodeURIComponent(appId)}/contacts/${encodeURIComponent(contactId)}`;

/** The three calls below each answer with the whole updated application. */
export const linkContact = (appId: string, contactId: string, f: LinkFields = {}) =>
  api<ApplicationDetail>(linkUrl(appId, contactId), { method: "POST", body: linkBody(f) });
export const editLink = (appId: string, contactId: string, f: LinkFields) =>
  api<ApplicationDetail>(linkUrl(appId, contactId), { method: "PATCH", body: linkBody(f) });
export const unlinkContact = (appId: string, contactId: string) =>
  api<ApplicationDetail>(linkUrl(appId, contactId), { method: "DELETE" });
