import { useId, useRef, useState } from "react";
import type { ApplicationSummary } from "../../api/types";
import { Icon } from "../../components/Icon";
import { StatusChip } from "../../components/StatusChip";
import { companyLabel, formatDate, isUnknownCompany } from "../../lib/format";
import { STATUSES, statusTone } from "../../lib/statuses";
import styles from "./KanbanBoard.module.css";

const NO_STATUS = "No status";

interface Props {
  items: ApplicationSummary[];
  onOpen: (id: string) => void;
  /** Ask to move an application to a status. The page confirms and saves. */
  onMove: (app: ApplicationSummary, status: string) => void;
  /** The application being saved right now, if any. */
  movingId: string | null;
}

/** 14 status columns in spec order (plus one for applications with no status, when there are any). */
export function KanbanBoard({ items, onOpen, onMove, movingId }: Props) {
  const base = useId();
  const [showEmpty, setShowEmpty] = useState(false);
  const dragging = useRef<ApplicationSummary | null>(null);
  const [over, setOver] = useState<string | null>(null);

  const columns: Array<{ name: string; status: string | null; cards: ApplicationSummary[] }> = [
    ...(items.some((a) => !a.status) ? [{ name: NO_STATUS, status: null, cards: items.filter((a) => !a.status) }] : []),
    ...STATUSES.map((s) => ({ name: s, status: s as string | null, cards: items.filter((a) => a.status === s) })),
  ];

  const drop = (column: { status: string | null }) => {
    const app = dragging.current;
    dragging.current = null;
    setOver(null);
    if (app && column.status && column.status !== app.status) onMove(app, column.status);
  };

  return (
    <div>
      <h2 className="sr-only">Board</h2>
      <label className={styles.toggle}>
        <input type="checkbox" checked={showEmpty} onChange={(e) => setShowEmpty(e.target.checked)} />
        Show empty columns
      </label>
      {/* Focusable so the keyboard can scroll a board that is wider than the screen. */}
      <div className={styles.scroller} role="region" aria-label="Kanban board" tabIndex={0}>
        <div className={styles.board}>
          {columns.map((c, index) => {
            const collapsed = c.cards.length === 0 && !showEmpty;
            return (
              <div
                key={c.name}
                role="group"
                aria-labelledby={`${base}-col${index}`}
                className={`${styles.column} ${collapsed ? styles.collapsed : ""} ${over === c.name ? styles.over : ""}`}
                onDragOver={(e) => {
                  if (!c.status || !dragging.current) return;
                  e.preventDefault();
                  setOver(c.name);
                }}
                onDragLeave={() => setOver((o) => (o === c.name ? null : o))}
                onDrop={(e) => {
                  e.preventDefault();
                  drop(c);
                }}
              >
                <h3 id={`${base}-col${index}`} className={styles.heading}>
                  <span className={styles.dot} style={{ background: `var(--tone-${statusTone(c.name)}-fg)` }} aria-hidden="true" />
                  <span className={styles.name}>{c.name}</span>{" "}
                  <span className={styles.count}>{c.cards.length}</span>
                </h3>
                {!collapsed && (
                  <ul className={styles.cards}>
                    {c.cards.map((a) => (
                      <Card
                        key={a.id}
                        a={a}
                        moving={movingId === a.id}
                        onOpen={onOpen}
                        onMove={onMove}
                        onDragStart={() => (dragging.current = a)}
                        onDragEnd={() => {
                          dragging.current = null;
                          setOver(null);
                        }}
                      />
                    ))}
                  </ul>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

interface CardProps {
  a: ApplicationSummary;
  moving: boolean;
  onOpen: (id: string) => void;
  onMove: (app: ApplicationSummary, status: string) => void;
  onDragStart: () => void;
  onDragEnd: () => void;
}

function Card({ a, moving, onOpen, onMove, onDragStart, onDragEnd }: CardProps) {
  const selectId = useId();
  const [picking, setPicking] = useState(false);
  const [target, setTarget] = useState(a.status ?? "");

  return (
    <li
      className={styles.card}
      draggable={!moving}
      aria-busy={moving || undefined}
      onDragStart={(e) => {
        e.dataTransfer?.setData("text/plain", a.id); // Firefox only starts a drag when something is set
        onDragStart();
      }}
      onDragEnd={onDragEnd}
    >
      <div className={styles.top}>
        <button
          type="button"
          className={`${styles.open} ${isUnknownCompany(a.company) ? styles.unknown : ""}`}
          data-open-id={a.id}
          aria-haspopup="dialog"
          onClick={() => onOpen(a.id)}
        >
          {companyLabel(a.company)}
        </button>
        {/* The non-drag way to move a card (WCAG 2.5.7). */}
        {!picking && (
          <button
            type="button"
            className={`btn-quiet btn-icon ${styles.moveButton}`}
            disabled={moving}
            aria-label={`Move ${companyLabel(a.company)} to…`}
            title="Move to…"
            onClick={() => {
              setTarget(a.status ?? "");
              setPicking(true);
            }}
          >
            <Icon name="arrow-right" />
          </button>
        )}
      </div>
      <div className={styles.role}>{a.role ?? <span className="muted">No job title</span>}</div>
      {a.applied_on && <div className={`${styles.small} muted`}>Applied {formatDate(a.applied_on)}</div>}
      {a.needs_review && <StatusChip kind="warning" label="Needs review" />}
      {moving && <div className={`${styles.small} muted`}>Moving…</div>}

      {picking && (
        <div className={styles.move}>
          <label htmlFor={selectId} className="sr-only">
            Move {companyLabel(a.company)} to
          </label>
          <select id={selectId} value={target} onChange={(e) => setTarget(e.target.value)}>
            {!a.status && <option value="">No status</option>}
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={!target || target === (a.status ?? "") || moving}
            onClick={() => {
              setPicking(false);
              onMove(a, target);
            }}
          >
            Move
          </button>
          <button type="button" onClick={() => setPicking(false)}>
            Cancel
          </button>
        </div>
      )}
    </li>
  );
}
