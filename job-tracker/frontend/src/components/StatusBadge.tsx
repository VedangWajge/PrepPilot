import { statusTone } from "../lib/statuses";
import styles from "./StatusBadge.module.css";

export function StatusBadge({ status }: { status: string | null }) {
  if (!status) return <span className="muted">No status</span>;
  return <span className={`${styles.badge} ${styles[statusTone(status)]}`}>{status}</span>;
}
