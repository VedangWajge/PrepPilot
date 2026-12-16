import { useId, useState } from "react";
import { acceptSuggestion, dismissSuggestion } from "../../../api/applications";
import type { ApplicationDetail, Suggestion } from "../../../api/types";
import { displayValue, fieldLabel, NEEDS_CONFIRMATION } from "../fields";
import { Problem } from "./Problem";
import { useAction } from "./useAction";
import styles from "./panel.module.css";

/** Changes the Sheet made after the app had already changed the same field. Nothing is applied until you choose. */
export function SuggestionsSection({ detail }: { detail: ApplicationDetail }) {
  const headingId = useId();
  const { run, busy, error, notice } = useAction(detail.id);
  const [confirmId, setConfirmId] = useState<string | null>(null);

  if (detail.suggestions.length === 0 && !notice) return null;

  const accept = (s: Suggestion, confirm: boolean) => {
    setConfirmId(null);
    void run(() => acceptSuggestion(detail.id, s.id, confirm), `Took the Sheet's ${fieldLabel(s.field).toLowerCase()}.`);
  };
  const keep = (s: Suggestion) =>
    void run(() => dismissSuggestion(detail.id, s.id), `Kept your ${fieldLabel(s.field).toLowerCase()}.`);

  return (
    <section aria-labelledby={headingId} className={`${styles.section} ${styles.callout}`}>
      <h3 id={headingId}>Changes from the Sheet</h3>
      <ul className={styles.plain}>
        {detail.suggestions.map((s) => {
          const label = fieldLabel(s.field);
          const asks = s.field === "status" && NEEDS_CONFIRMATION.includes(s.sheet_value ?? "");
          return (
            <li key={s.id} className={styles.suggestion}>
              <p>
                <strong>{label}</strong>
              </p>
              <p>
                You have: {displayValue(s.field, s.app_value)}
                <br />
                Sheet says: {displayValue(s.field, s.sheet_value)}
              </p>
              {confirmId === s.id ? (
                <div role="group" aria-label={`Confirm ${label}`} className={styles.confirm}>
                  <p>
                    Move this application to <strong>{s.sheet_value}</strong>?
                  </p>
                  <button type="button" onClick={() => setConfirmId(null)}>
                    Cancel
                  </button>
                  <button type="button" className="btn-primary" disabled={busy} onClick={() => accept(s, true)}>
                    Yes, take it
                  </button>
                </div>
              ) : (
                <div className={styles.row}>
                  <button
                    type="button"
                    disabled={busy}
                    aria-label={`Take the Sheet's ${label.toLowerCase()}`}
                    onClick={() => (asks ? setConfirmId(s.id) : accept(s, false))}
                  >
                    Take Sheet's
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    aria-label={`Keep my ${label.toLowerCase()}`}
                    onClick={() => keep(s)}
                  >
                    Keep mine
                  </button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <Problem error={error} />
      <p role="status" className="muted">
        {notice}
      </p>
    </section>
  );
}
