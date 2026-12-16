import { Icon } from "../../components/Icon";
import styles from "./ViewSwitch.module.css";

export type View = "table" | "kanban";

export function isView(value: string | null | undefined): value is View {
  return value === "table" || value === "kanban";
}

/** Table or Kanban: two buttons, the pressed one is the current view. */
export function ViewSwitch({ view, onChange }: { view: View; onChange: (view: View) => void }) {
  return (
    <div role="group" aria-label="View" className={styles.group}>
      {(["table", "kanban"] as const).map((v) => (
        <button key={v} type="button" aria-pressed={view === v} className={styles.button} onClick={() => onChange(v)}>
          <Icon name={v === "table" ? "list" : "board"} />
          {v === "table" ? "Table" : "Kanban"}
        </button>
      ))}
    </div>
  );
}
