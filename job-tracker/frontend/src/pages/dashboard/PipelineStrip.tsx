import { Link } from "react-router-dom";
import { statusTone, type Tone } from "../../lib/statuses";
import styles from "./PipelineStrip.module.css";

interface Props {
  counts: Array<{ status: string; count: number }>;
}

const STAGES: Array<{ tone: Tone; name: string }> = [
  { tone: "blue", name: "Applied" },
  { tone: "violet", name: "In process" },
  { tone: "green", name: "Offers" },
  { tone: "red", name: "Rejected" },
  { tone: "grey", name: "Parked or closed" },
];

/** The search at a glance: one strip, one segment per stage, as wide as it is full. Each segment opens the matching list. */
export function PipelineStrip({ counts }: Props) {
  const total = counts.reduce((n, c) => n + c.count, 0);
  const stages = STAGES.map((s) => {
    const members = counts.filter((c) => statusTone(c.status) === s.tone);
    return { ...s, statuses: members.map((c) => c.status), count: members.reduce((n, c) => n + c.count, 0) };
  });
  return (
    <nav aria-label="Pipeline" className={styles.strip}>
      <ul className={styles.list}>
        {stages.map((s) => {
          const query = s.statuses.map((x) => `status=${encodeURIComponent(x)}`).join("&");
          const share = total ? Math.round((s.count / total) * 100) : 0;
          return (
            <li key={s.tone} className={styles.item} style={{ flexGrow: Math.max(s.count, total * 0.08, 1) }}>
              <Link to={`/applications?${query}`} className={`${styles.segment} ${styles[s.tone]}`} title={`${s.name}: ${s.count} (${share}%)`}>
                <span className={styles.name}>{s.name}</span>
                <span className={`${styles.count} num`}>{s.count}</span>
                <span className={`${styles.share} num`}>{share}% of all</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
