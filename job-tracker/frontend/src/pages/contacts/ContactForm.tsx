import { useId, useState, type FormEvent } from "react";
import { ApiError } from "../../api/client";
import type { ContactFields } from "../../api/contacts";
import { CONTACT_TYPES } from "../../lib/contacts";
import styles from "./ContactForm.module.css";

export const EMPTY_CONTACT: ContactFields = {
  name: "",
  email: "",
  phone_e164: "",
  linkedin_url: "",
  company: "",
  designation: "",
  contact_type: "",
  notes: "",
};

interface Props {
  initial: ContactFields;
  submitLabel: string;
  /** Saves; throws an ApiError to show it under the form. */
  onSubmit: (values: ContactFields) => Promise<void>;
  onCancel: () => void;
  /** Called with the existing contact's id when the backend says this person is already there. */
  onOpenExisting?: (id: string) => void;
}

/** The profile fields, used to add a contact and to edit one. Only the name is required. */
export function ContactForm({ initial, submitLabel, onSubmit, onCancel, onOpenExisting }: Props) {
  const base = useId();
  const [values, setValues] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const set = (key: keyof ContactFields) => (value: string) => setValues((v) => ({ ...v, [key]: value }));

  const existingId = error instanceof ApiError && error.status === 409 ? error.problem.existing_contact_id : undefined;
  const existingName = error instanceof ApiError ? error.problem.existing_name : undefined;
  const badField = error instanceof ApiError && error.status === 422 ? error.problem.field : undefined;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await onSubmit(values);
    } catch (err) {
      setError(err instanceof Error ? err : new Error(String(err)));
      setBusy(false);
    }
  };

  const text = (key: keyof ContactFields, label: string, extra: { type?: string; required?: boolean; hint?: string; autoComplete?: string } = {}) => (
    <div className={styles.field}>
      <label htmlFor={`${base}-${key}`}>
        {label}
        {extra.required && <span aria-hidden="true"> *</span>}
      </label>
      <input
        id={`${base}-${key}`}
        type={extra.type ?? "text"}
        value={values[key]}
        required={extra.required}
        autoComplete={extra.autoComplete ?? "off"}
        aria-invalid={badField === key || undefined}
        aria-describedby={extra.hint ? `${base}-${key}-hint` : undefined}
        onChange={(e) => set(key)(e.target.value)}
      />
      {extra.hint && (
        <span id={`${base}-${key}-hint`} className={`${styles.hint} muted`}>
          {extra.hint}
        </span>
      )}
    </div>
  );

  return (
    <form onSubmit={(e) => void submit(e)}>
      {text("name", "Name", { required: true })}
      <div className={styles.field}>
        <label htmlFor={`${base}-type`}>Type</label>
        <select id={`${base}-type`} value={values.contact_type} onChange={(e) => set("contact_type")(e.target.value)}>
          <option value="">Not set</option>
          {CONTACT_TYPES.map((t) => (
            <option key={t.value} value={t.value}>
              {t.label}
            </option>
          ))}
        </select>
      </div>
      <div className={styles.pair}>
        {text("company", "Company")}
        {text("designation", "Designation")}
      </div>
      {text("email", "Email", { type: "email", autoComplete: "off" })}
      {text("phone_e164", "Phone", { type: "tel", hint: "With the country code, starting with +. Kept on this computer only." })}
      {text("linkedin_url", "LinkedIn profile", { type: "url", hint: "The web address of the profile." })}
      <div className={styles.field}>
        <label htmlFor={`${base}-notes`}>Notes</label>
        <textarea id={`${base}-notes`} rows={3} value={values.notes} onChange={(e) => set("notes")(e.target.value)} />
      </div>

      {error && (
        <div role="alert" className={styles.problem}>
          <p>
            {error.message} {existingId === undefined ? "Nothing was saved." : ""}
          </p>
          {typeof existingId === "string" && onOpenExisting && (
            <button type="button" onClick={() => onOpenExisting(existingId)}>
              Open {typeof existingName === "string" ? existingName : "that contact"}
            </button>
          )}
        </div>
      )}

      <div className={styles.actions}>
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" className="btn-primary" disabled={busy}>
          {busy ? "Saving…" : submitLabel}
        </button>
      </div>
    </form>
  );
}
