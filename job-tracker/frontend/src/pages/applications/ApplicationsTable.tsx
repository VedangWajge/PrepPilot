import type { ApplicationSummary } from "../../api/types";
import { Icon } from "../../components/Icon";
import { StatusBadge } from "../../components/StatusBadge";
import { StatusChip } from "../../components/StatusChip";
import { companyLabel, formatDate, formatRelative, isUnknownCompany } from "../../lib/format";
import { nextSort, sortState, type SortColumn } from "./filters";
import styles from "./ApplicationsTable.module.css";

const COLUMNS: Array<{ key: SortColumn; label: string }> = [
  { key: "company", label: "Company" },
  { key: "role", label: "Job title" },
  { key: "status", label: "Status" },
  { key: "applied_on", label: "Applied" },
  { key: "followup_due_on", label: "Next follow-up" },
  { key: "location", label: "Location" },
  { key: "needs_review", label: "Review" },
];

const ARROWS = { ascending: "arrow-up", descending: "arrow-down", none: null } as const;

interface Props {
  items: ApplicationSummary[];
  sort: string;
  onSort: (sort: string) => void;
  today: string;
  onOpen: (id: string) => void;
}

export function ApplicationsTable({ items, sort, onSort, today, onOpen }: Props) {
  return (
    // Focusable so the keyboard can scroll a table that is wider than the screen.
    <div className={styles.scroller} role="region" aria-label="Applications table" tabIndex={0}>
      <table className={styles.table}>
        <caption className="sr-only">
          Applications. Use the column buttons to sort.
        </caption>
        <thead>
          <tr>
            {COLUMNS.map((c) => {
              const state = sortState(sort, c.key);
              return (
                <th key={c.key} scope="col" aria-sort={state}>
                  <button type="button" className={styles.sort} onClick={() => onSort(nextSort(sort, c.key))}>
                    {c.label}
                    <span className={styles.arrow}>{ARROWS[state] && <Icon name={ARROWS[state]} size={14} />}</span>
                  </button>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {items.map((a) => (
            <Row key={a.id} a={a} today={today} onOpen={onOpen} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Row({ a, today, onOpen }: { a: ApplicationSummary; today: string; onOpen: (id: string) => void }) {
  return (
    // The whole row opens the panel with a click; the company button is the keyboard way in.
    <tr className={styles.clickable} onClick={() => onOpen(a.id)}>
      <th scope="row" className={styles.company}>
        <button
          type="button"
          className={`${styles.open} ${isUnknownCompany(a.company) ? styles.unknown : ""}`}
          data-open-id={a.id}
          aria-haspopup="dialog"
          onClick={(e) => {
            e.stopPropagation();
            onOpen(a.id);
          }}
        >
          {companyLabel(a.company)}
        </button>
        {a.removed_from_sheet_at && <span className={`${styles.removed} muted`}>Removed from the Sheet</span>}
      </th>
      <td className={styles.cell} title={a.role ?? undefined}>
        {a.role ?? <span className="muted">No job title</span>}
      </td>
      <td>
        <StatusBadge status={a.status} />
      </td>
      <td className={styles.date}>{formatDate(a.applied_on)}</td>
      <td className={styles.date}>
        {a.followup_due_on && (
          <>
            {formatDate(a.followup_due_on)}
            <span className={`${styles.rel} muted`}>{formatRelative(a.followup_due_on, today)}</span>
          </>
        )}
        {a.reply_received && <StatusChip kind="warning" label="Reply received" />}
      </td>
      <td className={styles.cell}>{a.location}</td>
      <td>
        <div className={styles.review}>
          {a.needs_review && <StatusChip kind="warning" label="Needs review" />}
          {a.needs_review && a.review_reason && (
            <span className={`${styles.small} ${styles.clip} muted`} title={a.review_reason}>
              {a.review_reason}
            </span>
          )}
          {a.pending_suggestions > 0 && (
            <span className={`${styles.small} muted`}>
              {a.pending_suggestions} Sheet {a.pending_suggestions === 1 ? "change" : "changes"} waiting
            </span>
          )}
        </div>
      </td>
    </tr>
  );
}

export function TableSkeleton() {
  return (
    <div className={styles.scroller} aria-hidden="true">
      <table className={styles.table}>
        <tbody>
          {Array.from({ length: 6 }, (_, i) => (
            <tr key={i}>
              {COLUMNS.map((c) => (
                <td key={c.key}>
                  <span className={styles.bar} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
