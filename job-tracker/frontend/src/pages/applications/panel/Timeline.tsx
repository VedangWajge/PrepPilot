import { useId } from "react";
import type { ApplicationDetail } from "../../../api/types";
import { formatDateTime } from "../../../lib/format";
import { describeActivity } from "../activityText";
import styles from "./panel.module.css";

const ACTORS: Record<string, string> = { sync: "Sheet sync", apps_script: "Apps Script" };

export function Timeline({ detail }: { detail: ApplicationDetail }) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className={styles.section}>
      <h3 id={headingId}>History</h3>
      {detail.activity.length === 0 ? (
        <p className="muted">Nothing recorded yet.</p>
      ) : (
        <ol className={styles.timeline}>
          {detail.activity.map((a) => (
            <li key={a.id}>
              <span className="muted">{formatDateTime(a.occurred_at)}</span>
              <br />
              {describeActivity(a)}
              {a.actor !== "me" && <span className="muted"> · {ACTORS[a.actor] ?? a.actor}</span>}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
