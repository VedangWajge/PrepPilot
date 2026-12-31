import { api, readToken, TOKEN_HEADER } from "./client";

export interface Me {
  name: string;
  email: string | null;
  is_admin: boolean;
}

export const getMe = () => api<Me>("/api/me");
export const renameMe = (name: string) => api<Me>("/api/me", { method: "PUT", body: { name } });
export const leave = (confirm: string) => api<{ deleted: boolean }>("/api/me:delete", { method: "POST", body: { confirm } });

/** Downloads a JSON copy of your own data. */
export async function downloadExport(): Promise<void> {
  const token = readToken();
  const response = await fetch("/api/me/export", { headers: token ? { [TOKEN_HEADER]: token } : {} });
  if (!response.ok) throw new Error("Couldn't make the export. Try again.");
  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement("a");
  link.href = url;
  link.download = "preppilot-export.json";
  link.click();
  URL.revokeObjectURL(url);
}
