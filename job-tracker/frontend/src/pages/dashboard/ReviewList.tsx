import { EmptyState } from "../../components/EmptyState";
import { companyLabel, formatDate, isUnknownCompany } from "../../lib/format";
import { StatusBadge } from "../../components/StatusBadge";
import styles from "./ReviewList.module.css";
import { useReviewQueue } from "./useReviewQueue";

/** FR-8: each flagged application with the reason it needs a look. Opening one shows the panel, where the fields are completed and the flag is cleared. */
export function ReviewList({ onOpen }: { onOpen: (id: string) => void }) {
  const query = useReviewQueue();

  return (
    <section aria-labelledby="review-heading" className={styles.section}>
      <div className={styles.head}>
        <h2 id="review-heading">Needs review</h2>
        {query.data && query.data.total > 0 && <span className={`${styles.count} num`}>{query.data.total}</span>}
      </div>

      {query.isPending && (
        <div role="status" aria-label="Loading the review list" className={styles.skeleton} />
      )}

      {query.isError && (
        <div role="alert" className={styles.problem}>
          <p>Couldn&apos;t load the review list. Nothing was changed.</p>
          <button type="button" onClick={() => void query.refetch()}>
            Retry
          </button>
        </div>
      )}

      {query.data && query.data.items.length === 0 && (
        <EmptyState title="Nothing needs review" icon="check">
          Applications the sync can&apos;t be sure about will appear here, with the reason.
        </EmptyState>
      )}

      {query.data && query.data.items.length > 0 && (
        <ul className={styles.list}>
          {query.data.items.map((a) => (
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
                <p className={styles.reason}>{a.review_reason ?? "No reason was recorded."}</p>
              </div>
              <div className={styles.side}>
                <StatusBadge status={a.status} />
                {a.applied_on && <span className="muted num">{formatDate(a.applied_on)}</span>}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
