import { useQuery } from "@tanstack/react-query";
import { api } from "../api/client";

interface RoleStatus {
  hosted?: boolean;
  role?: string;
  viewing?: string;
  user?: { name: string; email: string | null; is_admin: boolean } | null;
}

function useRoleStatus() {
  return useQuery({
    queryKey: ["system", "status"],
    queryFn: () => api<RoleStatus>("/api/system/status"),
    staleTime: Infinity,
    retry: false,
  });
}

/** "viewer" on the hosted site for an invited, view-only guest, or while looking at a tracker
 * someone shared. Everything else is a full account. This only shapes the screens: the server is
 * what refuses a viewer's changes. */
export function useIsViewer(): boolean {
  return useRoleStatus().data?.role === "viewer";
}

/** The name of the person whose shared tracker is on screen, or null for your own. */
export function useViewing(): string | null {
  return useRoleStatus().data?.viewing ?? null;
}

/** True on the hosted site for someone who is signed in to an account (so can share and be shared with). */
export function useHasAccount(): boolean {
  const data = useRoleStatus().data;
  return Boolean(data?.hosted && data.user && data.role !== "viewer");
}
