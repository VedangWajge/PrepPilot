import { useQuery } from "@tanstack/react-query";
import { api } from "../api/client";

/** "viewer" on the hosted site for an invited, view-only guest. Everything else is the owner.
 * This only shapes the screens: the server is what refuses a guest's changes. */
export function useIsViewer(): boolean {
  const status = useQuery({
    queryKey: ["system", "status"],
    queryFn: () => api<{ hosted?: boolean; role?: string }>("/api/system/status"),
    staleTime: Infinity,
    retry: false,
  });
  return status.data?.role === "viewer";
}
