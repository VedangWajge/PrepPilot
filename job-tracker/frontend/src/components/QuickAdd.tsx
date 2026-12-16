import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { createApplication } from "../api/applications";
import { ApiError } from "../api/client";
import { STATUSES } from "../lib/statuses";
import { Dialog } from "./Dialog";
import { Icon } from "./Icon";
import styles from "./QuickAdd.module.css";

const NOTICE_MS = 8000;

/** True when a key press is aimed at something you type into, so `N` must stay a letter. */
function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  return el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName);
}

/** The top-bar Quick Add button, the `N` shortcut and the form (FR-1: only company and job title are needed). */
export function QuickAdd() {
  const [open, setOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== "n" || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      if (isTyping(e.target) || document.querySelector('[aria-modal="true"]')) return;
      e.preventDefault();
      setOpen(true);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => () => clearTimeout(timer.current), []);

  const added = (message: string) => {
    setOpen(false);
    setNotice(message);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setNotice(""), NOTICE_MS);
  };

  return (
    <>
      <button type="button" className="btn-primary" aria-keyshortcuts="N" onClick={() => setOpen(true)}>
        <Icon name="plus" />
        Quick Add
        <kbd className={styles.key}>N</kbd>
      </button>
      <span role="status" className={styles.notice}>
        {notice}
      </span>
      {open && <QuickAddForm onClose={() => setOpen(false)} onAdded={added} />}
    </>
  );
}

function QuickAddForm({ onClose, onAdded }: { onClose: () => void; onAdded: (message: string) => void }) {
  const base = useId();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [values, setValues] = useState({
    company: "",
    role: "",
    status: "Applied",
    location: "",
    job_link: "",
    applied_on: "",
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | Error | null>(null);
  const set = (key: keyof typeof values) => (value: string) => setValues((v) => ({ ...v, [key]: value }));

  const existing = error instanceof ApiError ? error.problem.existing_application_id : undefined;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const saved = await createApplication({
        company: values.company,
        role: values.role,
        status: values.status,
        location: values.location.trim() || null,
        job_link: values.job_link.trim() || null,
        applied_on: values.applied_on || null,
      });
      void queryClient.invalidateQueries({ queryKey: ["applications"] });
      onAdded(
        saved.needs_review && saved.review_reason
          ? `Added ${saved.company}. Flagged for review: ${saved.review_reason}`
          : `Added ${saved.company}, ${saved.role}.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err : new Error(String(err)));
      setBusy(false);
    }
  };

  const field = (key: keyof typeof values, label: string, props: { type?: string; required?: boolean } = {}) => (
    <div className={styles.field}>
      <label htmlFor={`${base}-${key}`}>
        {label}
        {props.required && <span aria-hidden="true"> *</span>}
      </label>
      <input
        id={`${base}-${key}`}
        type={props.type ?? "text"}
        value={values[key]}
        required={props.required}
        onChange={(e) => set(key)(e.target.value)}
      />
    </div>
  );

  return (
    <Dialog title="Quick Add" onClose={onClose} initialFocus="input">
      <form onSubmit={(e) => void submit(e)}>
        <p className={`muted ${styles.lede}`}>Only the company and job title are needed. The rest is optional.</p>
        {field("company", "Company", { required: true })}
        {field("role", "Job title", { required: true })}
        <div className={styles.field}>
          <label htmlFor={`${base}-status`}>Status</label>
          <select id={`${base}-status`} value={values.status} onChange={(e) => set("status")(e.target.value)}>
            {STATUSES.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </div>
        {field("location", "Location")}
        {field("job_link", "Job link")}
        {field("applied_on", "Applied on", { type: "date" })}

        {error && (
          <div role="alert" className={styles.problem}>
            <p>
              {error.message} {typeof existing === "string" ? "" : "Nothing was added."}
            </p>
            {typeof existing === "string" && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  navigate(`/applications?app=${encodeURIComponent(existing)}`);
                }}
              >
                Open it
              </button>
            )}
          </div>
        )}

        <div className={styles.actions}>
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn-primary" disabled={busy}>
            Add application
          </button>
        </div>
      </form>
    </Dialog>
  );
}
