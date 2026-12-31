import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "../../api/client";
import type { SystemStatus } from "../../api/types";
import { useIsViewer } from "../../lib/role";
import { explainSyncProblem } from "../../lib/syncHelp";
import { CopyScript } from "./CopyScript";
import styles from "./GettingStarted.module.css";
import { SheetLink } from "./SheetLink";

/** A short checklist for someone new on the hosted site: connect Google, copy the sheet, link it, read it. */
export function GettingStarted() {
  const viewer = useIsViewer();
  const queryClient = useQueryClient();
  const status = useQuery({ queryKey: ["system-status"], queryFn: () => api<SystemStatus>("/api/system/status") });
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const data = status.data;
  if (viewer || !data?.hosted || !data.user || !data.onboarding || data.onboarding.dismissed) return null;

  const { copy_url: copyUrl, sheet_set: sheetSet } = data.onboarding;
  const last = data.sync.last_run;
  const synced = Boolean(last && !last.error && last.rows_seen > 0);
  if (synced) return null;

  async function run(job: () => Promise<unknown>, done?: string) {
    setBusy(true);
    setMessage(null);
    try {
      await job();
      if (done) setMessage(done);
    } catch (err: unknown) {
      setMessage(explainSyncProblem(err instanceof Error ? err.message : String(err)));
    } finally {
      setBusy(false);
      await queryClient.invalidateQueries({ queryKey: ["system-status"] });
      await queryClient.invalidateQueries({ queryKey: ["dashboard"] });
    }
  }

  const connect = () =>
    run(async () => {
      const reply = await api<{ authorization_url?: string }>("/api/google/connect", { method: "POST" });
      if (reply.authorization_url) window.location.assign(reply.authorization_url);
    });

  return (
    <section className={styles.card} aria-labelledby="start-heading">
      <h2 id="start-heading">Get started</h2>
      <p className="muted">Four short steps bring your applications in from your Gmail. Or skip them and add applications by hand.</p>
      <ol className={styles.steps}>
        <li className={data.google.connected ? styles.done : undefined}>
          <div>
            <strong>Connect your Google account</strong>
            <span className="muted"> so PrepPilot can read your sheet. It can only read.</span>
          </div>
          {data.google.connected ? (
            <span className={styles.tick}>Done</span>
          ) : data.google.client_configured ? (
            <button type="button" disabled={busy} onClick={() => void connect()}>
              Connect Google
            </button>
          ) : (
            <span className="muted">Not set up on this site yet.</span>
          )}
        </li>
        <li className={sheetSet ? styles.done : undefined}>
          <div>
            <strong>Make your own copy of the tracker sheet</strong>
            <span className="muted"> It comes with the Gmail reader already attached.</span>
          </div>
          {copyUrl ? (
            <a className={styles.button} href={copyUrl} target="_blank" rel="noopener noreferrer">
              Make a copy
            </a>
          ) : (
            <span className="muted">Ask the owner for the template link.</span>
          )}
        </li>
        <li className={sheetSet ? styles.done : undefined}>
          <div>
            <strong>Paste the link of your copy</strong>
            <span className="muted"> Open your copy and copy the address from the browser.</span>
          </div>
          {sheetSet ? <span className={styles.tick}>Done</span> : <SheetLink />}
        </li>
        <li>
          <div>
            <strong>Turn on the Gmail reader</strong>
            <span className="muted">
              {" "}
              In your sheet choose Extensions, then Apps Script. Pick <code>setup</code> in the toolbar and press Run. Google asks you to approve it: choose Advanced, then Go to project.
            </span>
            <details className={styles.more}>
              <summary>The script is missing or empty?</summary>
              <p className="muted">Copy it here, paste it over everything in Apps Script, press Save, then run <code>setup</code>.</p>
              <CopyScript />
            </details>
          </div>
        </li>
        <li>
          <div>
            <strong>Bring your applications in</strong>
            <span className="muted"> Reads your sheet now, and again every few minutes.</span>
          </div>
          <button type="button" disabled={busy || !sheetSet || !data.google.connected} onClick={() => void run(() => api("/api/sync/sheet", { method: "POST" }), "Done. Your applications are in.")}>
            Sync now
          </button>
        </li>
      </ol>
      {message && (
        <p role="status" className={styles.message}>
          {message}
        </p>
      )}
      <p>
        <button type="button" className={styles.link} onClick={() => void run(() => api("/api/settings", { method: "PUT", body: { onboarding_dismissed: true } }))}>
          Skip, I&apos;ll add applications by hand
        </button>
      </p>
    </section>
  );
}
