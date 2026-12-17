import { useQuery } from "@tanstack/react-query";
import { api } from "../../api/client";
import type { Dashboard } from "../../api/types";

/** The key starts with "applications", so every save on any screen refreshes the dashboard too. */
export function useDashboard() {
  return useQuery({
    queryKey: ["applications", "dashboard"],
    queryFn: () => api<Dashboard>("/api/dashboard"),
  });
}
