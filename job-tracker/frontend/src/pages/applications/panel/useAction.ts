import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ApiError } from "../../../api/client";
import type { ApplicationDetail } from "../../../api/types";

/**
 * Runs one save call for the side panel. On success the application and the list are refreshed
 * from the answer; on failure nothing was saved and `error` says why. A 409 also reloads the
 * application, so the panel shows what is really saved.
 */
export function useAction(id: string) {
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const [notice, setNotice] = useState("");

  async function run(call: () => Promise<ApplicationDetail>, done: string): Promise<ApplicationDetail | null> {
    setBusy(true);
    setError(null);
    setNotice("");
    try {
      const detail = await call();
      queryClient.setQueryData(["application", id], detail);
      void queryClient.invalidateQueries({ queryKey: ["applications"] });
      setNotice(done);
      return detail;
    } catch (e) {
      setError(e instanceof Error ? e : new Error(String(e)));
      if (e instanceof ApiError && e.status === 409) {
        void queryClient.invalidateQueries({ queryKey: ["application", id] });
      }
      return null;
    } finally {
      setBusy(false);
    }
  }

  return { run, busy, error, notice, setError };
}
