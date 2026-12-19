import { api } from "./client";
import type { CommunicationEntry } from "./types";

export interface NewCommunication {
  application_id: string | null;
  contact_id: string | null;
  channel: string;
  direction: string;
  /** An ISO date and time with its zone. */
  occurred_at: string;
  /** Sent exactly as typed: the log keeps it word for word. */
  original_text: string;
  corrects_id?: string;
}

export const logCommunication = (body: NewCommunication) =>
  api<CommunicationEntry>("/api/communications", { method: "POST", body });
