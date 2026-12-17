import { api } from "./client";
import type { ContactDetail } from "./types";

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
