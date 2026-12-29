import { Link } from "react-router-dom";
import { StatusChip } from "../../components/StatusChip";
import { formatDate } from "../../lib/format";
import type { Dashboard } from "../../api/types";
import styles from "./StatTiles.module.css";

function Tile({ label, value, to, tone, children }: { label: string; value: number; to: string; tone: "total" | "due" | "coming" | "review"; children?: React.ReactNode }) {
  return (
    <Link to={to} className={`${styles.tile} ${styles[tone]}`}>
      <p className={styles.label}>{label}</p>
      <p className={`${styles.value} num`}>{value}</p>
      <div className={styles.note}>{children}</div>
    </Link>
  );
}

/** FR-9 elements 1, 3, 4 and 5 as stat tiles (spec 11.5). Status colours only where they mean something. */
export function StatTiles({ data }: { data: Dashboard }) {
  const { followups, upcoming, needs_review: review } = data;
  const next = upcoming.items.find((a) => a.followup_due_on)?.followup_due_on;
  return (
    <div className={styles.row} role="group" aria-label="Summary">
      <Tile label="Total applications" value={data.total} to="/applications" tone="total">
        <span className="muted">+{data.added_this_week} this week</span>
      </Tile>
      <Tile label="Follow-ups due" value={followups.total} to="/followups" tone="due">
        {followups.overdue > 0 ? (
          <StatusChip kind="serious" label={`${followups.overdue} overdue`} />
        ) : (
          <span className="muted">{followups.total === 0 ? "None due" : "None overdue"}</span>
        )}
      </Tile>
      <Tile
        label="Interviews and assessments"
        value={upcoming.total}
        tone="coming"
        to="/applications?status=Assessment&status=Interview+Scheduled&status=Technical+Interview&status=HR+Interview"
      >
        <span className="muted">{next ? `Next: ${formatDate(next)}` : upcoming.total ? "No dates set" : "None coming up"}</span>
      </Tile>
      <Tile label="Needs review" value={review.total} to="/applications?review=1" tone="review">
        {review.total > 0 ? <StatusChip kind="warning" label="Needs a look" /> : <span className="muted">All clear</span>}
      </Tile>
    </div>
  );
}
