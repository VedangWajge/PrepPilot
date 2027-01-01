import { api } from "./client";

export interface MyShare {
  id: string;
  email: string;
  shared_at: string;
}
export interface MyShares {
  limit: number;
  shares: MyShare[];
}
export interface SharedTracker {
  id: string;
  name: string;
  email: string;
  shared_at: string;
}

export const getMyShares = () => api<MyShares>("/api/sharing");
export const shareWith = (email: string) => api<MyShare>("/api/sharing", { method: "POST", body: { email } });
export const stopSharing = (id: string) => api<{ removed: boolean }>(`/api/sharing/${id}`, { method: "DELETE" });
export const getShared = () => api<{ trackers: SharedTracker[] }>("/api/shared");
