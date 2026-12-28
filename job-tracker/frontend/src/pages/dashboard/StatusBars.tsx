import { useState } from "react";
import { Link } from "react-router-dom";
import { statusTone } from "../../lib/statuses";
import styles from "./StatusBars.module.css";

interface Props {
  counts: Array<{ status: string; count: number }>;
  other: number;
}

/** FR-9 element 2 (spec 11.5): ranked-by-pipeline horizontal bars in one hue, with a table view and links to the filtered list. */
export function StatusBars({ counts, other }: Props) {
  const [table, setTable] = useState(false);
  const total = counts.reduce((n, c) => n + c.count, 0) + other;
  const max = Math.max(1, ...counts.map((c) => c.count));
  const share = (n: number) => (total ? Math.round((n / total) * 100) : 0);

  return (
    <section aria-labelledby="by-status-heading" className={styles.card}>
      <div className={styles.head}>
        <h2 id="by-status-heading">By status</h2>
        <button type="button" aria-pressed={table} onClick={() => setTable(!table)}>
          {table ? "Show chart" : "Show table"}
        </button>
      </div>

      {table ? (
        <table className={styles.table}>
          <thead>
            <tr>
              <th scope="col">Status</th>
              <th scope="col">Applications</th>
              <th scope="col">Share</th>
            </tr>
          </thead>
          <tbody>
            {counts.map((c) => (
              <tr key={c.status}>
                <th scope="row">{c.status}</th>
                <td className="num">{c.count}</td>
                <td className="num">{share(c.count)}%</td>
              </tr>
            ))}
            {other > 0 && (
              <tr>
                <th scope="row">Other</th>
                <td className="num">{other}</td>
                <td className="num">{share(other)}%</td>
              </tr>
            )}
          </tbody>
        </table>
      ) : (
        <ul className={styles.bars}>
          {counts.map((c) => (
            <li key={c.status}>
              <Link
                to={`/applications?status=${encodeURIComponent(c.status)}`}
                className={styles.bar}
                title={`${c.status}: ${c.count} (${share(c.count)}% of ${total})`}
              >
                <span className={styles.name}>{c.status}</span>{" "}
                <span className={styles.track} aria-hidden="true">
                  <span className={`${styles.fill} ${styles[statusTone(c.status)]}`} style={{ width: `${(c.count / max) * 100}%` }} />
                </span>
                <span className={`${styles.value} num`}>
                  {c.count}
                  <span className={styles.share}>{share(c.count)}%</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {other > 0 && !table && <p className="muted">{other} with no recognised status are not shown.</p>}
    </section>
  );
}
