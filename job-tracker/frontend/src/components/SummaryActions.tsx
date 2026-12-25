import { useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import { approveSummary, rejectSummary } from "../api/ai";
import type { CommunicationSummary } from "../api/types";
import { Dialog } from "./Dialog";
import styles from "./CommunicationLog.module.css";

const STATE_LABEL: Record<string, string> = {
  pending: "Waiting for your approval. It is not used until you approve it.",
  approved: "Approved. It can be used when writing follow-ups.",
  rejected: "Rejected. It is not used.",
};

/** FR-26..28: an AI summary under the entry it describes. The entry's own words are never changed. */
export function SummaryBlock({ summary, when }: { summary: CommunicationSummary; when: string }) {
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ["application"] });
    await queryClient.invalidateQueries({ queryKey: ["contacts"] });
  };
  const run = async (work: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await work();
      await refresh();
      setEditing(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={styles.summary} data-state={summary.state}>
      <p className={styles.ai}>
        AI-generated · {summary.state === "pending" ? "pending approval" : summary.state}
      </p>
      <p className={`${styles.text} ${summary.state === "rejected" ? styles.rejected : ""}`}>{summary.text}</p>
      <p className={`${styles.ai} muted`}>{STATE_LABEL[summary.state] ?? ""}</p>
      {error && (
        <p role="alert" className={styles.problem}>
          {error}
        </p>
      )}
      <div className={styles.summaryActions}>
        {summary.state === "pending" && (
          <>
            <button type="button" disabled={busy} onClick={() => void run(() => approveSummary(summary.id))} aria-label={`Approve the summary of the entry from ${when}`}>
              Approve
            </button>
            <button type="button" disabled={busy} onClick={() => setEditing(true)} aria-label={`Edit the summary of the entry from ${when}`}>
              Edit
            </button>
          </>
        )}
        {summary.state !== "rejected" && (
          <button type="button" className="btn-quiet" disabled={busy} onClick={() => void run(() => rejectSummary(summary.id))} aria-label={`${summary.state === "approved" ? "Stop using" : "Reject"} the summary of the entry from ${when}`}>
            {summary.state === "approved" ? "Stop using" : "Reject"}
          </button>
        )}
      </div>
      {editing && <EditSummary summary={summary} busy={busy} onSave={(text) => void run(() => approveSummary(summary.id, text))} onClose={() => setEditing(false)} />}
    </div>
  );
}

function EditSummary({ summary, busy, onSave, onClose }: { summary: CommunicationSummary; busy: boolean; onSave: (text: string) => void; onClose: () => void }) {
  const id = useId();
  const [text, setText] = useState(summary.text);
  return (
    <Dialog title="Edit the summary" onClose={onClose} initialFocus="textarea">
      <div className={styles.field}>
        <label htmlFor={`${id}-t`}>Summary</label>
        <textarea id={`${id}-t`} rows={8} value={text} onChange={(e) => setText(e.target.value)} />
        <span className={`${styles.hint} muted`}>The entry's own words stay as they were. Only this summary changes.</span>
      </div>
      <div className={styles.actions}>
        <button type="button" onClick={onClose}>
          Cancel
        </button>
        <button type="button" className="btn-primary" disabled={busy || !text.trim()} onClick={() => onSave(text)}>
          Save and approve
        </button>
      </div>
    </Dialog>
  );
}
