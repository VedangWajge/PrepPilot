import { useState } from "react";
import { EmptyState } from "../../components/EmptyState";
import { companyLabel, formatDateTime } from "../../lib/format";
import type { DashboardActivity } from "../../api/types";
import { describeActivity } from "../applications/activityText";
import styles from "./RecentActivity.module.css";

const ACTORS: Record<string, string> = { sync: "Sheet sync", apps_script: "Apps Script" };

/** Entries shown before "Show more". */
const FIRST = 3;

/** FR-9 element 6: the last 20 timeline entries, newest first; the first 3 show, the rest open on request. */
export function RecentActivity({ items, onOpen }: { items: DashboardActivity[]; onOpen: (id: string) => void }) {
  const [all, setAll] = useState(false);
  const shown = all ? items : items.slice(0, FIRST);
  if (items.length === 0) return <EmptyState title="No activity yet">Changes to your applications will be listed here.</EmptyState>;
  return (
    <>
    <ol className={styles.list}>
      {shown.map((a) => (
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
    {items.length > FIRST && (
      <p className={`${styles.more} muted`}>
        Showing {shown.length} of {items.length}.{" "}
        <button type="button" className="btn-quiet" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? "Show fewer" : "Show more"}
        </button>
      </p>
    )}
    </>
  );
}
