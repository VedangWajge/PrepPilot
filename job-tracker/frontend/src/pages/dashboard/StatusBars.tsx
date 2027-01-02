import { useState } from "react";
import { Link } from "react-router-dom";
import { CLOSED_STATUSES, statusTone } from "../../lib/statuses";
import styles from "./StatusBars.module.css";

interface Props {
  counts: Array<{ status: string; count: number }>;
  other: number;
}

/**
 * FR-9 element 2 (spec 11.5): horizontal bars in pipeline order, split into open and closed, with a table view and
 * links to the filtered list. Empty statuses are named in one line instead of drawn; the table still lists them all.
 */
export function StatusBars({ counts, other }: Props) {
  const [table, setTable] = useState(false);
  const total = counts.reduce((n, c) => n + c.count, 0) + other;
  const max = Math.max(1, ...counts.map((c) => c.count));
  const share = (n: number) => (total ? Math.round((n / total) * 100) : 0);
  const filled = counts.filter((c) => c.count > 0);
  const empty = counts.filter((c) => c.count === 0).map((c) => c.status);
  const groups = [
    { name: "Open", rows: filled.filter((c) => !CLOSED_STATUSES.includes(c.status)) },
    { name: "Closed", rows: filled.filter((c) => CLOSED_STATUSES.includes(c.status)) },
  ].filter((g) => g.rows.length > 0);

  return (
    <section aria-labelledby="by-status-heading" className={styles.card}>
      <div className={styles.head}>
        <div className={styles.title}>
          <h2 id="by-status-heading">By status</h2>
          <span className={`${styles.total} num`}>
            {total} {total === 1 ? "application" : "applications"}
          </span>
        </div>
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
                <th scope="row">
                  <span className={`${styles.key} ${styles[statusTone(c.status)]}`} aria-hidden="true" />
                  {c.status}
                </th>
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
        <>
          {groups.map((g) => {
            const sum = g.rows.reduce((n, c) => n + c.count, 0);
            const headingId = `by-status-${g.name.toLowerCase()}`;
            return (
              <div key={g.name} className={styles.group}>
                <div className={styles.groupHead}>
                  <h3 id={headingId}>{g.name}</h3>
                  <span className="num">
                    {sum} · {share(sum)}%
                  </span>
                </div>
                <ul className={styles.bars} aria-labelledby={headingId}>
                  {g.rows.map((c) => (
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
                          {c.count} <span className={styles.share}>{share(c.count)}%</span>
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
          {empty.length > 0 && <p className={styles.empty}>None yet: {empty.join(", ")}</p>}
        </>
      )}
      {other > 0 && !table && <p className="muted">{other} with no recognised status are not shown.</p>}
    </section>
  );
}
