import type { ReactNode } from "react";
import { Icon, type IconName } from "./Icon";
import styles from "./EmptyState.module.css";

/** What a list shows when it has nothing: a short line on why, and the next step. */
export function EmptyState({ icon = "inbox", title, children }: { icon?: IconName; title: string; children?: ReactNode }) {
  return (
    <div className={styles.box}>
      <Icon name={icon} size={20} />
      <p className={styles.title}>{title}</p>
      {children && <div className={`${styles.body} muted`}>{children}</div>}
    </div>
  );
}
