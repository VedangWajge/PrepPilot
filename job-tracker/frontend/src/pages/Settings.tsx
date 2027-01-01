import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import { api } from "../api/client";
import { getFollowupSettings, putFollowupSettings } from "../api/followups";
import type { SystemStatus } from "../api/types";
import { StatusChip } from "../components/StatusChip";
import { GeminiSettings } from "./GeminiSettings";
import { Account } from "./account/Account";
import { People } from "./people/People";
import { Sharing } from "./shared/Sharing";
import { CopyScript } from "./start/CopyScript";
import { SheetLink } from "./start/SheetLink";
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

/** Connects or disconnects Google. Hosted, "connect" leaves for Google and comes back to the
 * callback page; locally, the backend opens the sign-in itself and answers when it is done. */
function GoogleConnection({ google }: { google: SystemStatus["google"] }) {
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(path: string) {
    setBusy(true);
    setError(null);
    try {
      const reply = await api<{ authorization_url?: string }>(path, { method: "POST" });
      if (reply.authorization_url) {
        window.location.assign(reply.authorization_url);
        return;
      }
      await queryClient.invalidateQueries({ queryKey: ["system-status"] });
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {google.connected ? (
        <>
          <StatusChip kind="good" label={`Connected as ${google.account ?? "your account"}`} />{" "}
          <button type="button" disabled={busy} onClick={() => void run("/api/google/disconnect")}>
            Disconnect
          </button>
        </>
      ) : (
        <>
          <StatusChip kind="warning" label="Not connected" />{" "}
          {google.client_configured ? (
            <button type="button" disabled={busy} onClick={() => void run("/api/google/connect")}>
              Connect Google
            </button>
          ) : (
            <span className="muted">No Google client is set up yet.</span>
          )}
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </>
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
              <GoogleConnection google={data.google} />
            </dd>
          </div>
          <div className={styles.row}>
            <dt>
              Your sheet
              <span className={`${styles.hint} muted`}>The link of the Google Sheet your applications live in.</span>
            </dt>
            <dd>
              {data.onboarding?.sheet_set && <p className="muted">A sheet is linked.</p>}
              <SheetLink current={data.onboarding?.sheet_set} />
            </dd>
          </div>
          {data.user && (
            <div className={styles.row}>
              <dt>
                Gmail reader
                <span className={`${styles.hint} muted`}>The script in your sheet that reads your Gmail every morning.</span>
              </dt>
              <dd>
                <CopyScript label="Copy the newest script" />
                <p className="muted">In your sheet, open Extensions, then Apps Script. Paste it over everything, press Save, then run <code>setup</code> once.</p>
              </dd>
            </div>
          )}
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
          {data.user && (
            <div className={styles.row}>
              <dt>
                Your account
                <span className={`${styles.hint} muted`}>Name, your data, and leaving.</span>
              </dt>
              <dd>
                <Account />
              </dd>
            </div>
          )}
          {data.user && (
            <div className={styles.row}>
              <dt>
                Sharing
                <span className={`${styles.hint} muted`}>Let someone look at your tracker.</span>
              </dt>
              <dd>
                <Sharing />
              </dd>
            </div>
          )}
          {data.user?.is_admin && (
            <div className={styles.row}>
              <dt>
                People
                <span className={`${styles.hint} muted`}>Who can sign in to this site.</span>
              </dt>
              <dd>
                <People />
              </dd>
            </div>
          )}
          <div className={styles.row}>
            <dt>Version</dt>
            <dd className="num">{data.app_version}</dd>
          </div>
        </dl>
      )}
    </section>
  );
}
