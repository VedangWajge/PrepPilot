import type { ApplicationDetail } from "../../../api/types";
import { StatusBadge } from "../../../components/StatusBadge";
import { StatusChip } from "../../../components/StatusChip";
import { companyLabel, formatDateTime } from "../../../lib/format";
import { Timeline } from "../panel/Timeline";
import styles from "./ApplicationPage.module.css";

function Fact({ label, value }: { label: string; value: string | null | undefined }) {
  if (!value) return null;
  return (
    <div className={styles.fact}>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

/** What a view-only guest sees of one application: its facts, notes and history, with no forms. */
export function ViewerApplication({ detail, back }: { detail: ApplicationDetail; back: React.ReactNode }) {
  return (
    <section>
      {back}
      <header className={styles.header}>
        <h1>{companyLabel(detail.company)}</h1>
        <div className={styles.sub}>
          <span className="muted">{detail.role ?? "No job title"}</span>
          <StatusBadge status={detail.status} />
          {detail.needs_review && <StatusChip kind="warning" label="Needs review" />}
          <span className="muted">Updated {formatDateTime(detail.updated_at)}</span>
        </div>
      </header>
      <dl className={styles.facts}>
        <Fact label="Location" value={detail.location} />
        <Fact label="Work mode" value={detail.work_mode} />
        <Fact label="Source" value={detail.source} />
        <Fact label="Applied on" value={detail.applied_on} />
        <Fact label="Next follow-up" value={detail.followup_due_on} />
        <Fact label="Salary" value={detail.salary} />
        <Fact label="Resume" value={detail.resume_label} />
        <Fact label="Job link" value={detail.job_link} />
      </dl>
      {detail.notes_long && (
        <section className={styles.narrow}>
          <h3>Notes</h3>
          <p className={styles.preserved}>{detail.notes_long}</p>
        </section>
      )}
      {detail.job_description && (
        <section className={styles.narrow}>
          <h3>Job description</h3>
          <p className={styles.preserved}>{detail.job_description}</p>
        </section>
      )}
      <Timeline detail={detail} />
    </section>
  );
}
