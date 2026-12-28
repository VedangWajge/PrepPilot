import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import { api } from "../api/client";
import { getFollowupSettings, putFollowupSettings } from "../api/followups";
import type { SystemStatus } from "../api/types";
import { StatusChip } from "../components/StatusChip";
import { GeminiSettings } from "./GeminiSettings";
import styles from "./Settings.module.css";

function formatTime(iso: string): string {
  return new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" });
}

/** FR-19: the default number of days between follow-ups. */
function FollowupInterval() {
  const id = useId();
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: ["followup-settings"], queryFn: getFollowupSettings });
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [saved, setSaved] = useState(false);
  const current = query.data?.default_interval_days;
  const value = draft ?? (current !== undefined ? String(current) : "");
  const days = Number(value);
  const valid = value.trim() !== "" && Number.isInteger(days) && days >= 1 && days <= 365;

  return (
    <div className={styles.row}>
      <dt>
        <label htmlFor={id}>Follow-up interval</label>
        <span className={`${styles.hint} muted`}>Days between follow-ups. An application or a contact can use its own.</span>
      </dt>
      <dd>
        {query.isError ? (
          <span role="alert">Couldn&apos;t load it. {query.error.message}</span>
        ) : (
          <form
            className={styles.inline}
            onSubmit={(e) => {
              e.preventDefault();
              setError(null);
              setSaved(false);
              putFollowupSettings(days)
                .then(async () => {
                  await queryClient.invalidateQueries({ queryKey: ["followup-settings"] });
                  setDraft(null);
                  setSaved(true);
                })
                .catch((err: unknown) => setError(err instanceof Error ? err : new Error(String(err))));
            }}
          >
            <input id={id} type="number" inputMode="numeric" min={1} max={365} value={value} onChange={(e) => { setDraft(e.target.value); setSaved(false); }} aria-invalid={!valid || undefined} />
            <button type="submit" disabled={!valid || draft === null || days === current}>
              Save
            </button>
            <span role="status" className="muted">
              {saved ? "Saved." : ""}
            </span>
            {error && <span role="alert">{error.message} Nothing was changed.</span>}
          </form>
        )}
      </dd>
    </div>
  );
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
          <FollowupInterval />
          <GeminiSettings />
          <div className={styles.row}>
            <dt>Version</dt>
            <dd className="num">{data.app_version}</dd>
          </div>
        </dl>
      )}
    </section>
  );
}
