import { useEffect, useId, useRef, useState } from "react";
import { changeStatus } from "../../../api/applications";
import type { ApplicationDetail } from "../../../api/types";
import { StatusBadge } from "../../../components/StatusBadge";
import { STATUSES } from "../../../lib/statuses";
import { NEEDS_CONFIRMATION } from "../fields";
import { Problem } from "./Problem";
import { useAction } from "./useAction";
import styles from "./panel.module.css";

export function StatusSection({ detail }: { detail: ApplicationDetail }) {
  const selectId = useId();
  const [target, setTarget] = useState(detail.status ?? "");
  const [confirming, setConfirming] = useState(false);
  const [seen, setSeen] = useState(detail.status);
  const cancel = useRef<HTMLButtonElement>(null);
  const { run, busy, error, notice } = useAction(detail.id);

  // A new status from the server is the new starting point for the picker.
  if (seen !== detail.status) {
    setSeen(detail.status);
    setTarget(detail.status ?? "");
    setConfirming(false);
  }

  useEffect(() => {
    if (confirming) cancel.current?.focus();
  }, [confirming]);

  const same = target === (detail.status ?? "");
  const needsConfirm = NEEDS_CONFIRMATION.includes(target);

  const submit = (confirm: boolean) => {
    void run(() => changeStatus(detail.id, detail.status, target, confirm), `Status is now ${target}.`);
  };

  return (
    <section aria-labelledby={`${selectId}-h`} className={styles.section}>
      <h3 id={`${selectId}-h`}>Status</h3>
      <p>
        <StatusBadge status={detail.status} />
      </p>
      <div className={styles.row}>
        <label htmlFor={selectId}>Change to</label>
        <select
          id={selectId}
          value={target}
          onChange={(e) => {
            setTarget(e.target.value);
            setConfirming(false);
          }}
        >
          {detail.status === null && <option value="">No status</option>}
          {STATUSES.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
        <button
          type="button"
          disabled={same || !target || busy}
          onClick={() => (needsConfirm ? setConfirming(true) : submit(false))}
        >
          Save status
        </button>
      </div>
      {confirming && (
        <div role="group" aria-label="Confirm the status change" className={styles.confirm}>
          <p>
            Move this application to <strong>{target}</strong>? You can change it again later.
          </p>
          <button type="button" ref={cancel} onClick={() => setConfirming(false)}>
            Cancel
          </button>
          <button type="button" disabled={busy} onClick={() => submit(true)}>
            Yes, move to {target}
          </button>
        </div>
      )}
      <Problem error={error} />
      <p role="status" className="muted">
        {notice}
      </p>
    </section>
  );
}
