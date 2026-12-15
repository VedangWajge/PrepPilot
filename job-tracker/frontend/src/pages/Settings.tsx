import { useQuery } from "@tanstack/react-query";
import { api } from "../api/client";
import type { SystemStatus } from "../api/types";
import { StatusChip } from "../components/StatusChip";

function formatTime(iso: string): string {
  return new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" });
}

export function Settings() {
  const { data, error, isPending } = useQuery({
    queryKey: ["system-status"],
    queryFn: () => api<SystemStatus>("/api/system/status"),
  });

  return (
    <section>
      <h1>Settings</h1>
      {isPending && <p>Loading the backend status…</p>}
      {error && (
        <p role="alert">
          <StatusChip kind="critical" label="Can't reach the backend" /> {error.message}
        </p>
      )}
      {data && (
        <dl>
          <dt>Google</dt>
          <dd>
            {data.google.connected ? (
              <StatusChip kind="good" label={`Connected as ${data.google.account ?? "your account"}`} />
            ) : (
              <StatusChip kind="warning" label="Not connected" />
            )}
          </dd>
          <dt>Sheet sync</dt>
          <dd>
            {data.sync.ready ? (
              <StatusChip kind="good" label="Ready" />
            ) : (
              <>
                <StatusChip kind="warning" label="Not ready" /> {data.sync.not_ready_reason}
              </>
            )}
            {data.sync.last_run && (
              <p>
                {data.sync.last_run.error ? (
                  <>
                    <StatusChip kind="critical" label="Last sync failed" /> {data.sync.last_run.error}
                  </>
                ) : (
                  <>
                    Last sync {formatTime(data.sync.last_run.started_at)}: {data.sync.last_run.rows_seen} rows,{" "}
                    {data.sync.last_run.created} new, {data.sync.last_run.updated} changed.
                  </>
                )}
              </p>
            )}
          </dd>
          <dt>Version</dt>
          <dd>{data.app_version}</dd>
        </dl>
      )}
    </section>
  );
}
