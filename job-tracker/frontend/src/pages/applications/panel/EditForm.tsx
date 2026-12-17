import { useId } from "react";
import { editApplication } from "../../../api/applications";
import { ApiError } from "../../../api/client";
import type { ApplicationDetail, FieldConflict } from "../../../api/types";
import { safeHref } from "../../../lib/safeUrl";
import { displayValue, EDIT_FIELDS, fieldLabel, fieldValue, type FieldKey } from "../fields";
import { Problem } from "./Problem";
import { useAction } from "./useAction";
import styles from "./panel.module.css";

/** What the person typed in one field, and what that field held when they started typing. */
export interface Edit {
  value: string;
  base: string;
}
export type Draft = Partial<Record<FieldKey, Edit>>;

export function dirtyKeys(draft: Draft): FieldKey[] {
  return (Object.keys(draft) as FieldKey[]).filter((k) => draft[k] && draft[k]!.value !== draft[k]!.base);
}

function conflictsOf(error: Error): FieldConflict[] {
  const list = error instanceof ApiError && error.status === 409 ? error.problem.conflicts : null;
  return Array.isArray(list) ? (list as FieldConflict[]) : [];
}

/** How the 13 fields are grouped in the panel. Short fields sit two to a row. */
/** The group names, for a screen that shows only some of them. */
export type GroupName = "Job" | "Dates" | "Job description" | "Notes";

const GROUPS: Array<{ legend: GroupName; keys: readonly FieldKey[]; short?: boolean }> = [
  { legend: "Job", keys: ["company", "role", "location", "work_mode", "source", "job_link", "resume_label", "salary"] },
  { legend: "Dates", keys: ["applied_on", "last_communication_on", "next_followup_on"], short: true },
  { legend: "Notes", keys: ["notes_long"] },
  { legend: "Job description", keys: ["job_description"] },
];

interface Props {
  detail: ApplicationDetail;
  draft: Draft;
  setDraft: (next: Draft) => void;
  /** Show only these groups (the full page splits them across tabs). Default: all. */
  groups?: readonly GroupName[];
  /** Show the Sheet-only data (old contact text and notes) under the fields. The full page shows it elsewhere. */
  showSheetData?: boolean;
  /** On the full page the save bar sits in the page, not edge to edge in a drawer. */
  inline?: boolean;
}

export function EditForm({ detail, draft, setDraft, groups, showSheetData = true, inline = false }: Props) {
  const idBase = useId();
  const { run, busy, error, notice, setError } = useAction(detail.id);
  const dirty = dirtyKeys(draft);
  const href = safeHref(draft.job_link?.value ?? detail.job_link);

  const valueOf = (key: FieldKey) => draft[key]?.value ?? fieldValue(detail, key);

  const edit = (key: FieldKey, value: string) => {
    const base = draft[key]?.base ?? fieldValue(detail, key);
    setDraft({ ...draft, [key]: { value, base } });
  };

  /** Saves the changed fields. `bases` replaces what a field was expected to hold (after a conflict). */
  const save = async (bases: Partial<Record<string, string | null>> = {}) => {
    const changes: Record<string, { expected: string | null; value: string | null }> = {};
    for (const key of dirty) {
      const e = draft[key]!;
      const expected = key in bases ? (bases[key] ?? "") : e.base;
      changes[key] = { expected: expected || null, value: e.value.trim() || null };
    }
    const saved = await run(() => editApplication(detail.id, changes), "Saved.");
    if (saved) {
      setDraft({});
    }
  };

  // A 409 from the save names the fields that changed underneath the edit.
  const shown = error ? conflictsOf(error) : [];

  const useCurrent = () => {
    const next = { ...draft };
    for (const c of shown) delete next[c.field as FieldKey];
    setDraft(next);
    setError(null);
  };
  const keepMine = () => {
    const bases = Object.fromEntries(shown.map((c) => [c.field, c.current]));
    setError(null);
    void save(bases);
  };

  return (
    <section aria-label="Details" className={styles.section}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (dirty.length && !busy) void save();
        }}
      >
        {GROUPS.filter((g) => !groups || groups.includes(g.legend)).map((group) => (
          <fieldset key={group.legend} className={styles.group}>
            <legend className={groups?.length === 1 ? "sr-only" : undefined}>{group.legend}</legend>
            <div className={group.short ? styles.grid : undefined}>
              {EDIT_FIELDS.filter((f) => group.keys.includes(f.key)).map((f) => {
                const id = `${idBase}-${f.key}`;
                const conflicting = shown.some((c) => c.field === f.key);
                return (
                  <div key={f.key} className={styles.field}>
                    <label htmlFor={id}>{f.label}</label>
                    {f.kind === "long" ? (
                      <textarea
                        id={id}
                        rows={4}
                        value={valueOf(f.key)}
                        aria-invalid={conflicting || undefined}
                        onChange={(e) => edit(f.key, e.target.value)}
                      />
                    ) : (
                      <input
                        id={id}
                        type={f.kind === "date" ? "date" : "text"}
                        value={valueOf(f.key)}
                        aria-invalid={conflicting || undefined}
                        onChange={(e) => edit(f.key, e.target.value)}
                      />
                    )}
                    {f.key === "job_link" && href && (
                      <a href={href} target="_blank" rel="noopener noreferrer" className={styles.small}>
                        Open the job link
                      </a>
                    )}
                  </div>
                );
              })}
            </div>
          </fieldset>
        ))}

        {showSheetData && (detail.legacy_contact || detail.sheet_notes) && (
          <dl className={styles.readonly}>
            {detail.legacy_contact && (
              <>
                <dt>Contact (from the Sheet)</dt>
                <dd>{detail.legacy_contact}</dd>
              </>
            )}
            {detail.sheet_notes && (
              <>
                <dt>Sheet notes</dt>
                <dd>{detail.sheet_notes}</dd>
              </>
            )}
          </dl>
        )}

        {shown.length > 0 && (
          <div role="alert" className={styles.problem}>
            <p>Someone, or the Sheet sync, changed these since you opened this application. Nothing was saved.</p>
            <ul>
              {shown.map((c) => (
                <li key={c.field}>
                  {fieldLabel(c.field)}: it is now {displayValue(c.field, c.current)}; you had started from{" "}
                  {displayValue(c.field, c.expected)}.
                </li>
              ))}
            </ul>
            <div className={styles.row}>
              <button type="button" onClick={useCurrent}>
                Use the current values
              </button>
              <button type="button" className="btn-primary" disabled={busy} onClick={keepMine}>
                Save my edits anyway
              </button>
            </div>
          </div>
        )}
        {shown.length === 0 && <Problem error={error} />}

        <div className={inline ? `${styles.footer} ${styles.footerInline}` : styles.footer}>
          <p role="status" className={styles.footerNote}>
            {dirty.length > 0 ? `${dirty.length} unsaved ${dirty.length === 1 ? "change" : "changes"}` : notice}
          </p>
          <button type="button" disabled={dirty.length === 0 || busy} onClick={() => setDraft({})}>
            Discard edits
          </button>
          <button type="submit" className="btn-primary" disabled={dirty.length === 0 || busy}>
            Save changes
          </button>
        </div>
      </form>
    </section>
  );
}
