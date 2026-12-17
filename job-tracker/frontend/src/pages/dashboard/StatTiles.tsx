import { StatusChip } from "../../components/StatusChip";
import { formatDate } from "../../lib/format";
import type { Dashboard } from "../../api/types";
import styles from "./StatTiles.module.css";

function Tile({ label, value, children }: { label: string; value: number; children?: React.ReactNode }) {
  return (
    <div className={styles.tile}>
      <p className={styles.label}>{label}</p>
      <p className={`${styles.value} num`}>{value}</p>
      <div className={styles.note}>{children}</div>
    </div>
  );
}

/** FR-9 elements 1, 3, 4 and 5 as stat tiles (spec 11.5). Status colours only where they mean something. */
export function StatTiles({ data }: { data: Dashboard }) {
  const { followups, upcoming, needs_review: review } = data;
  const next = upcoming.items.find((a) => a.next_followup_on)?.next_followup_on;
  return (
    <div className={styles.row} role="group" aria-label="Summary">
      <Tile label="Total applications" value={data.total}>
        <span className="muted">+{data.added_this_week} this week</span>
      </Tile>
      <Tile label="Follow-ups due" value={followups.total}>
        {followups.overdue > 0 ? (
          <StatusChip kind="serious" label={`${followups.overdue} overdue`} />
        ) : (
          <span className="muted">{followups.total === 0 ? "None due" : "None overdue"}</span>
        )}
      </Tile>
      <Tile label="Interviews and assessments" value={upcoming.total}>
        <span className="muted">{next ? `Next: ${formatDate(next)}` : upcoming.total ? "No dates set" : "None coming up"}</span>
      </Tile>
      <Tile label="Needs review" value={review.total}>
        {review.total > 0 ? <StatusChip kind="warning" label="Needs a look" /> : <span className="muted">All clear</span>}
      </Tile>
    </div>
  );
}
