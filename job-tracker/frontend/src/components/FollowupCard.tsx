import { useState } from "react";
import { Link } from "react-router-dom";
import { cancelFollowup, resumeFollowup } from "../api/followups";
import type { FollowupItem } from "../api/types";
import { companyLabel, formatDate, formatRelative } from "../lib/format";
import { followupStateLabel, isOpen } from "../lib/followups";
import { DraftFlow } from "./DraftFlow";
import { CompleteDialog, RescheduleDialog, useFollowupSave } from "./FollowupDialogs";
import { Problem } from "../pages/applications/panel/Problem";
import { StatusChip } from "./StatusChip";
import styles from "./FollowupCard.module.css";

const KIND = { overdue: "serious", due: "warning", paused_reply_received: "warning" } as const;

/** One follow-up with what you can do to it. `showApplication` adds a link to the application (the Follow-ups page). */
export function FollowupCard({ item, today, showApplication = false }: { item: FollowupItem; today: string; showApplication?: boolean }) {
  const [dialog, setDialog] = useState<"done" | "date" | "draft" | null>(null);
  const { run, busy, error } = useFollowupSave();
  const open = isOpen(item);
  const paused = item.state === "paused_reply_received";
  const kind = KIND[item.display_state as keyof typeof KIND];

  return (
    <li className={styles.card}>
      <div className={styles.head}>
        <div className={styles.who}>
          {showApplication ? (
            <Link to={`/applications/${encodeURIComponent(item.application_id)}`}>{companyLabel(item.company)}</Link>
          ) : (
            <span>{item.contact_name ?? "The application"}</span>
          )}
          {showApplication && <span className="muted">{item.role ?? "No job title"}</span>}
          {showApplication && item.contact_name && <span className="muted">via {item.contact_name}</span>}
        </div>
        {(open || item.display_state !== "done") && (
          <span className={styles.state}>
            {kind ? <StatusChip kind={kind} label={followupStateLabel(item)} /> : <span className="muted">{followupStateLabel(item)}</span>}
          </span>
        )}
      </div>
      <p className={`${styles.due} num`}>
        {open ? "Due" : item.state === "done" ? "Was due" : "Was due"} {formatDate(item.due_on)}
        {open && <span className="muted"> · {formatRelative(item.due_on, today)}</span>}
        {item.state === "done" && item.channel_used && <span className="muted"> · sent by {item.channel_used.replace("_", " ")}</span>}
      </p>
      {paused && <p className={styles.note}>They replied after your last message. Resume if you still want to follow up, or mark it done or cancel it.</p>}
      <Problem error={error} />
      {open && (
        <div className={styles.actions}>
          {paused ? (
            <button type="button" disabled={busy} onClick={() => void run(() => resumeFollowup(item.id))}>
              Resume
            </button>
          ) : null}
          <button type="button" disabled={busy} onClick={() => setDialog("draft")}>
            Write a message
          </button>
          <button type="button" disabled={busy} onClick={() => setDialog("date")}>
            Change date
          </button>
          <button type="button" disabled={busy} onClick={() => void run(() => cancelFollowup(item.id))}>
            Cancel
          </button>
          <button type="button" className="btn-primary" disabled={busy} onClick={() => setDialog("done")}>
            Mark as done
          </button>
        </div>
      )}
      {dialog === "done" && <CompleteDialog item={item} onClose={() => setDialog(null)} />}
      {dialog === "draft" && <DraftFlow item={item} onClose={() => setDialog(null)} />}
      {dialog === "date" && <RescheduleDialog item={item} onClose={() => setDialog(null)} />}
    </li>
  );
}
