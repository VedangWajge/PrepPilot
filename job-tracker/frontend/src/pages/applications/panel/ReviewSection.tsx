import { useId } from "react";
import { clearReview } from "../../../api/applications";
import type { ApplicationDetail } from "../../../api/types";
import { StatusChip } from "../../../components/StatusChip";
import { Problem } from "./Problem";
import { useAction } from "./useAction";
import styles from "./panel.module.css";

/** Shown only while the application is flagged. Clearing changes the flag and nothing else (FR-6). */
export function ReviewSection({ detail }: { detail: ApplicationDetail }) {
  const headingId = useId();
  const { run, busy, error, notice } = useAction(detail.id);
  if (!detail.needs_review && !notice) return null;
  return (
    <section aria-labelledby={headingId} className={`${styles.section} ${styles.callout}`}>
      <h3 id={headingId}>Review</h3>
      {detail.needs_review && (
        <>
          <p>
            <StatusChip kind="warning" label="Needs review" />
          </p>
          {detail.review_reason && <p>{detail.review_reason}</p>}
          <button type="button" disabled={busy} onClick={() => void run(() => clearReview(detail.id), "Review cleared.")}>
            Clear review
          </button>
        </>
      )}
      <Problem error={error} />
      <p role="status" className="muted">
        {notice}
      </p>
    </section>
  );
}
