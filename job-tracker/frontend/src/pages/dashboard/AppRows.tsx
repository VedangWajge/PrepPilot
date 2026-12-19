import { useState } from "react";
import { StatusBadge } from "../../components/StatusBadge";
import { StatusChip } from "../../components/StatusChip";
import { companyLabel, daysFrom, formatDate, formatRelative, isUnknownCompany } from "../../lib/format";
import type { ApplicationSummary } from "../../api/types";
import styles from "./AppRows.module.css";

/** Rows shown before "Show all". */
const FIRST = 8;

interface Props {
  items: ApplicationSummary[];
  today: string;
  total: number;
  onOpen: (id: string) => void;
}

/** A short list of applications with their next date. Opening one shows the side panel. */
export function AppRows({ items, today, total, onOpen }: Props) {
  const [all, setAll] = useState(false);
  const shown = all ? items : items.slice(0, FIRST);
  return (
    <>
      <ul className={styles.list}>
        {shown.map((a) => {
          const overdue = a.followup_due_on ? (daysFrom(a.followup_due_on, today) ?? 0) < 0 : false;
          return (
            <li key={a.id} className={styles.row}>
              <div className={styles.main}>
                <button
                  type="button"
                  className={`${styles.open} ${isUnknownCompany(a.company) ? styles.unknown : ""}`}
                  data-open-id={a.id}
                  aria-haspopup="dialog"
                  onClick={() => onOpen(a.id)}
                >
                  {companyLabel(a.company)}
                </button>
                <span className={styles.role}>{a.role ?? <span className="muted">No job title</span>}</span>
              </div>
              <div className={styles.side}>
                <StatusBadge status={a.status} />
                {a.reply_received ? (
                  <StatusChip kind="warning" label="Reply received" />
                ) : a.followup_due_on ? (
                  <span className={`${styles.date} num`}>
                    {overdue && <StatusChip kind="serious" label="Overdue" />}
                    <span className="muted">
                      {formatDate(a.followup_due_on)} · {formatRelative(a.followup_due_on, today)}
                    </span>
                  </span>
                ) : (
                  <span className="muted">No date</span>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {(items.length > FIRST || total > items.length) && (
        <p className={`${styles.more} muted`}>
          Showing {shown.length} of {total}.{" "}
          {items.length > FIRST && (
            <button type="button" className="btn-quiet" onClick={() => setAll(!all)}>
              {all ? "Show fewer" : "Show more"}
            </button>
          )}
        </p>
      )}
    </>
  );
}
