import { useEffect, useId, useRef, useState } from "react";
import { Icon } from "../../components/Icon";
import { STATUSES, type Status, statusTone } from "../../lib/statuses";
import styles from "./StatusFilter.module.css";

interface Props {
  selected: Status[];
  onChange: (next: Status[]) => void;
}

/** "Status" button that opens a checklist of the 15 statuses. Esc or a click outside closes it. */
export function StatusFilter({ selected, onChange }: Props) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const listId = useId();

  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);

  const toggle = (s: Status) => onChange(selected.includes(s) ? selected.filter((x) => x !== s) : [...selected, s]);

  return (
    <div
      ref={root}
      className={styles.root}
      onKeyDown={(e) => {
        if (e.key === "Escape" && open) {
          e.stopPropagation();
          setOpen(false);
          button.current?.focus();
        }
      }}
    >
      <button
        ref={button}
        type="button"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        onClick={() => setOpen(!open)}
      >
        <Icon name="filter" />
        Status
        {selected.length > 0 && (
          <>
            <span className={styles.count} aria-hidden="true">
              {selected.length}
            </span>
            <span className="sr-only"> ({selected.length} selected)</span>
          </>
        )}
        <Icon name="chevron-down" />
      </button>
      {open && (
        <div id={listId} role="group" aria-label="Filter by status" className={styles.popover}>
          <ul className={styles.list}>
            {STATUSES.map((s) => (
              <li key={s}>
                <label className={styles.option}>
                  <input type="checkbox" checked={selected.includes(s)} onChange={() => toggle(s)} />
                  <span className={styles.dot} style={{ background: `var(--stage-${statusTone(s)})` }} aria-hidden="true" />
                  {s}
                </label>
              </li>
            ))}
          </ul>
          <div className={styles.footer}>
            <button type="button" className="btn-quiet" disabled={selected.length === 0} onClick={() => onChange([])}>
              Clear statuses
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
