import { useQuery } from "@tanstack/react-query";
import { api } from "../../api/client";
import type { ApplicationList } from "../../api/types";

/** The applications flagged Needs Review. The key starts with "applications", so every save refreshes it. */
export function useReviewQueue() {
  return useQuery({
    queryKey: ["applications", "review-queue"],
    queryFn: () => api<ApplicationList>("/api/applications?needs_review=true"),
  });
}
