import styles from "./StatusChip.module.css";

export type StatusKind = "good" | "warning" | "serious" | "critical";

// Spec 11.6: chips are outlined, never filled. The icon and border carry the status colour; the
// label is in the normal text colour. Each kind has its own icon shape, so colour is never alone.
const ICONS: Record<StatusKind, string> = {
  good: "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm-2 15-4-4 1.4-1.4L10 14.2l6.6-6.6L18 9z",
  warning: "M12 2 1 21h22L12 2zm1 15h-2v-2h2v2zm0-4h-2V9h2v4z",
  serious: "M12 1 1 12l11 11 11-11L12 1zm1 14h-2v-2h2v2zm0-4h-2V7h2v4z",
  critical: "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm5 13.6-1.4 1.4-3.6-3.6L8.4 17 7 15.6 10.6 12 7 8.4 8.4 7l3.6 3.6L15.6 7 17 8.4 13.4 12l3.6 3.6z",
};

export function StatusChip({ kind, label }: { kind: StatusKind; label: string }) {
  return (
    <span className={`${styles.chip} ${styles[kind]}`} data-kind={kind}>
      <svg className={styles.icon} viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false">
        <path d={ICONS[kind]} fill="currentColor" />
      </svg>
      <span>{label}</span>
    </span>
  );
}
