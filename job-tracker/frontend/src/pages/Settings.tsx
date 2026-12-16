import { useQuery } from "@tanstack/react-query";
import { api } from "../api/client";
import type { SystemStatus } from "../api/types";
import { StatusChip } from "../components/StatusChip";
import styles from "./Settings.module.css";

function formatTime(iso: string): string {
  return new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" });
}

export function Settings() {
  const { data, error, isPending } = useQuery({
    queryKey: ["system-status"],
    queryFn: () => api<SystemStatus>("/api/system/status"),
  });

  return (
    <section className={styles.page}>
      <h1>Settings</h1>
      {isPending && <p className="muted">Loading the backend status…</p>}
      {error && (
        <p role="alert" className={styles.problem}>
          <StatusChip kind="critical" label="Can't reach the backend" /> {error.message}
        </p>
      )}
      {data && (
        <dl className={styles.list}>
          <div className={styles.row}>
            <dt>
              Google
              <span className={`${styles.hint} muted`}>Read-only access to your Sheet.</span>
            </dt>
            <dd>
              {data.google.connected ? (
                <StatusChip kind="good" label={`Connected as ${data.google.account ?? "your account"}`} />
              ) : (
                <StatusChip kind="warning" label="Not connected" />
              )}
            </dd>
          </div>
          <div className={styles.row}>
            <dt>
              Sheet sync
              <span className={`${styles.hint} muted`}>Brings new and changed rows in from the Sheet.</span>
            </dt>
            <dd>
              {data.sync.ready ? (
                <StatusChip kind="good" label="Ready" />
              ) : (
                <>
                  <StatusChip kind="warning" label="Not ready" /> <span>{data.sync.not_ready_reason}</span>
                </>
              )}
              {data.sync.last_run && (
                <p className={styles.last}>
                  {data.sync.last_run.error ? (
                    <>
                      <StatusChip kind="critical" label="Last sync failed" /> {data.sync.last_run.error}
                    </>
                  ) : (
                    <span className="muted">
                      Last sync {formatTime(data.sync.last_run.started_at)}: {data.sync.last_run.rows_seen} rows,{" "}
                      {data.sync.last_run.created} new, {data.sync.last_run.updated} changed.
                    </span>
                  )}
                </p>
              )}
            </dd>
          </div>
          <div className={styles.row}>
            <dt>Version</dt>
            <dd className="num">{data.app_version}</dd>
          </div>
        </dl>
      )}
    </section>
  );
}
