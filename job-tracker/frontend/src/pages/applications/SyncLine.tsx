import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../../api/client";
import type { SyncRun, SystemStatus } from "../../api/types";
import { Icon } from "../../components/Icon";
import { formatAgo } from "../../lib/format";
import styles from "./SyncLine.module.css";

/** "Synced 3 h ago · Sync now" (spec 11.3), with the result announced politely. */
export function SyncLine() {
  const queryClient = useQueryClient();
  const status = useQuery({
    queryKey: ["system-status"],
    queryFn: () => api<SystemStatus>("/api/system/status"),
  });
  const sync = useMutation({
    mutationFn: () => api<SyncRun>("/api/sync/sheet", { method: "POST" }),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ["applications"] });
      void queryClient.invalidateQueries({ queryKey: ["system-status"] });
    },
  });

  const last = status.data?.sync.last_run ?? null;
  const ready = status.data?.sync.ready ?? false;
  const reason = status.data?.sync.not_ready_reason ?? null;

  let text = "";
  if (status.data) {
    if (last && !last.error) text = `Synced ${formatAgo(last.finished_at ?? last.started_at)}`;
    else if (last?.error) text = `The last sync failed: ${last.error}`;
    else text = "Not synced yet";
  }

  return (
    <div className={`${styles.line} muted`}>
      <span>{text}</span>
      {status.data && (
        <button type="button" onClick={() => sync.mutate()} disabled={!ready || sync.isPending}>
          <Icon name="refresh" />
          {sync.isPending ? "Syncing…" : "Sync now"}
        </button>
      )}
      {status.data && !ready && reason && <span>{reason}</span>}
      <span role="status" className={sync.isError || sync.isSuccess ? undefined : "sr-only"}>
        {sync.isSuccess && `Sync finished: ${sync.data.created} new, ${sync.data.updated} changed.`}
        {sync.isError && `Nothing was changed. ${sync.error.message}`}
      </span>
    </div>
  );
}
