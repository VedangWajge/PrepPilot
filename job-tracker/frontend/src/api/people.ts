import { api } from "./client";

export interface Person {
  id: string;
  name: string;
  email: string | null;
  is_admin: boolean;
  disabled: boolean;
  joined_at: string;
  last_login_at: string | null;
}

export interface Invitation {
  id: string;
  email: string;
  invited_at: string;
}

export interface People {
  invite_only: boolean;
  limit: number;
  people: Person[];
  invites: Invitation[];
}

export const getPeople = () => api<People>("/api/people");
export const invite = (email: string) => api<Invitation>("/api/people/invites", { method: "POST", body: { email } });
export const removeInvite = (id: string) => api<{ removed: boolean }>(`/api/people/invites/${id}`, { method: "DELETE" });
export const turnOff = (id: string) => api<Person>(`/api/people/${id}:disable`, { method: "POST" });
export const turnOn = (id: string) => api<Person>(`/api/people/${id}:enable`, { method: "POST" });
