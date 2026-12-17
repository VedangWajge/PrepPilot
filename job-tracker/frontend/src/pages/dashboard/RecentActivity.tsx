import { EmptyState } from "../../components/EmptyState";
import { companyLabel, formatDateTime } from "../../lib/format";
import type { DashboardActivity } from "../../api/types";
import { describeActivity } from "../applications/activityText";
import styles from "./RecentActivity.module.css";

const ACTORS: Record<string, string> = { sync: "Sheet sync", apps_script: "Apps Script" };

/** FR-9 element 6: the last 20 timeline entries, newest first. */
export function RecentActivity({ items, onOpen }: { items: DashboardActivity[]; onOpen: (id: string) => void }) {
  if (items.length === 0) return <EmptyState title="No activity yet">Changes to your applications will be listed here.</EmptyState>;
  return (
    <ol className={styles.list}>
      {items.map((a) => (
        <li key={a.id} className={styles.row}>
          <p className={styles.what}>
            {a.application_id ? (
              <button type="button" className={styles.open} aria-haspopup="dialog" onClick={() => onOpen(a.application_id!)}>
                {companyLabel(a.company)}
              </button>
            ) : (
              <strong>Contact</strong>
            )}
            <span className={styles.text}>{describeActivity({ id: a.id, type: a.type, actor: a.actor, payload: a.payload, occurred_at: a.occurred_at })}</span>
          </p>
          <p className={`${styles.when} muted num`}>
            {formatDateTime(a.occurred_at)}
            {a.actor !== "me" && ` · ${ACTORS[a.actor] ?? a.actor}`}
          </p>
        </li>
      ))}
    </ol>
  );
}
