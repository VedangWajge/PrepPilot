import { useQueryClient } from "@tanstack/react-query";
import { useId, useState, type FormEvent, type ReactNode } from "react";
import { cancelOverdueFollowups, changeFollowup, completeFollowup, scheduleFollowup } from "../api/followups";
import type { FollowupItem } from "../api/types";
import { CHANNELS, toLocalInput } from "../lib/communications";
import { formatDate, todayInIndia } from "../lib/format";
import { addDays } from "../lib/followups";
import { Dialog } from "./Dialog";
import styles from "./FollowupDialogs.module.css";

/** Runs one save and refreshes everything that shows follow-ups. A failed save says nothing was saved. */
export function useFollowupSave() {
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  async function run(call: () => Promise<unknown>): Promise<boolean> {
    setBusy(true);
    setError(null);
    try {
      await call();
      await Promise.all(
        ["application", "applications", "followups"].map((key) => queryClient.invalidateQueries({ queryKey: [key] })),
      );
      return true;
    } catch (e) {
      setError(e instanceof Error ? e : new Error(String(e)));
      return false;
    } finally {
      setBusy(false);
    }
  }
  return { run, busy, error };
}

function Shell({
  title,
  onClose,
  error,
  busy,
  submitLabel,
  canSubmit = true,
  onSubmit,
  children,
}: {
  title: string;
  onClose: () => void;
  error: Error | null;
  busy: boolean;
  submitLabel: string;
  canSubmit?: boolean;
  onSubmit: () => Promise<void>;
  children: ReactNode;
}) {
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!busy && canSubmit) void onSubmit();
  };
  return (
    <Dialog title={title} onClose={onClose} initialFocus="input, textarea">
      <form onSubmit={submit}>
        {children}
        {error && (
          <p role="alert" className={styles.problem}>
            {error.message} Nothing was saved.
          </p>
        )}
        <div className={styles.actions}>
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn-primary" disabled={busy || !canSubmit}>
            {busy ? "Saving…" : submitLabel}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

function Field({ id, label, children, hint }: { id: string; label: string; children: ReactNode; hint?: string }) {
  return (
    <div className={styles.field}>
      <label htmlFor={id}>{label}</label>
      {children}
      {hint && <span className={`${styles.hint} muted`}>{hint}</span>}
    </div>
  );
}

/** Asks before clearing every overdue follow-up. They are cancelled, not deleted, and each keeps its history entry. */
export function ClearOverdueDialog({
  count,
  onClose,
  onDone,
}: {
  count: number;
  onClose: () => void;
  onDone: (cleared: number) => void;
}) {
  const { run, busy, error } = useFollowupSave();
  return (
    <Shell
      title="Clear overdue follow-ups?"
      onClose={onClose}
      error={error}
      busy={busy}
      submitLabel={`Clear ${count}`}
      onSubmit={async () => {
        let cleared = count;
        if (
          await run(async () => {
            cleared = (await cancelOverdueFollowups()).cleared;
          })
        ) {
          onDone(cleared);
          onClose();
        }
      }}
    >
      <p>
        {count === 1 ? "1 follow-up is" : `${count} follow-ups are`} overdue. Clearing {count === 1 ? "it" : "them"} cancels the
        reminder, not the application: statuses stay as they are, and each one stays in the application&apos;s history.
      </p>
      <p className="muted">Follow-ups that are due today or later, and replies waiting for review, are not touched.</p>
    </Shell>
  );
}

export function RescheduleDialog({ item, onClose }: { item: FollowupItem; onClose: () => void }) {
  const id = useId();
  const [date, setDate] = useState(item.due_on);
  const { run, busy, error } = useFollowupSave();
  return (
    <Shell
      title="Change the follow-up date"
      onClose={onClose}
      error={error}
      busy={busy}
      submitLabel="Save date"
      canSubmit={date !== "" && date !== item.due_on}
      onSubmit={async () => {
        if (await run(() => changeFollowup(item.id, { due_on: date }))) onClose();
      }}
    >
      <p className="muted">
        {item.company}
        {item.contact_name ? ` · ${item.contact_name}` : ""}. Now due {formatDate(item.due_on)}.
      </p>
      <Field id={`${id}-d`} label="New date">
        <input id={`${id}-d`} type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
      </Field>
    </Shell>
  );
}

/** FR-22: after a send, log it and confirm or edit the next date. */
export function CompleteDialog({ item, onClose }: { item: FollowupItem; onClose: () => void }) {
  const id = useId();
  const today = todayInIndia();
  const [text, setText] = useState("");
  const [channel, setChannel] = useState("email");
  const [when, setWhen] = useState(() => toLocalInput(new Date()));
  const [next, setNext] = useState(true);
  const [nextDate, setNextDate] = useState(() => addDays(today, item.interval_days));
  const { run, busy, error } = useFollowupSave();
  return (
    <Shell
      title="Mark this follow-up as done"
      onClose={onClose}
      error={error}
      busy={busy}
      submitLabel="Save and finish"
      canSubmit={text.trim() !== "" && (!next || nextDate >= today)}
      onSubmit={async () => {
        const ok = await run(() =>
          completeFollowup(item.id, {
            channel,
            direction: "outbound",
            occurred_at: new Date(when).toISOString(),
            original_text: text,
            schedule_next: next,
            ...(next && { next_due_on: nextDate }),
          }),
        );
        if (ok) onClose();
      }}
    >
      <p className="muted">
        {item.company}
        {item.contact_name ? ` · ${item.contact_name}` : ""}. What you sent is saved in the communication log.
      </p>
      <Field id={`${id}-t`} label="What you sent *" hint="Saved exactly as typed, and it cannot be edited later.">
        <textarea id={`${id}-t`} rows={5} value={text} onChange={(e) => setText(e.target.value)} />
      </Field>
      <div className={styles.pair}>
        <Field id={`${id}-c`} label="Channel">
          <select id={`${id}-c`} value={channel} onChange={(e) => setChannel(e.target.value)}>
            {CHANNELS.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>
        </Field>
        <Field id={`${id}-w`} label="When">
          <input id={`${id}-w`} type="datetime-local" value={when} max={toLocalInput(new Date())} onChange={(e) => setWhen(e.target.value)} required />
        </Field>
      </div>
      <label className={styles.check}>
        <input type="checkbox" checked={next} onChange={(e) => setNext(e.target.checked)} />
        Schedule the next follow-up
      </label>
      {next && (
        <Field id={`${id}-n`} label="Next follow-up on" hint={`${item.interval_days} days from today is ${formatDate(addDays(today, item.interval_days))}.`}>
          <input id={`${id}-n`} type="date" value={nextDate} min={today} onChange={(e) => setNextDate(e.target.value)} required />
        </Field>
      )}
    </Shell>
  );
}

export function ScheduleDialog({
  applicationId,
  company,
  contacts,
  allowApplication,
  intervalHint,
  onClose,
}: {
  applicationId: string;
  company: string;
  /** People linked to the application who have no open follow-up yet. */
  contacts: Array<{ id: string; name: string }>;
  /** Whether there is no open follow-up for the application itself yet. */
  allowApplication: boolean;
  intervalHint: number;
  onClose: () => void;
}) {
  const id = useId();
  const today = todayInIndia();
  const [contact, setContact] = useState(allowApplication ? "" : (contacts[0]?.id ?? ""));
  const [date, setDate] = useState(() => addDays(today, intervalHint));
  const { run, busy, error } = useFollowupSave();
  return (
    <Shell
      title="Schedule a follow-up"
      onClose={onClose}
      error={error}
      busy={busy}
      submitLabel="Schedule"
      canSubmit={date !== ""}
      onSubmit={async () => {
        if (await run(() => scheduleFollowup(applicationId, { due_on: date, ...(contact && { contact_id: contact }) }))) onClose();
      }}
    >
      <p className="muted">{company}</p>
      <Field id={`${id}-d`} label="Follow up on" hint={`${intervalHint} days from today is ${formatDate(addDays(today, intervalHint))}.`}>
        <input id={`${id}-d`} type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
      </Field>
      <Field id={`${id}-c`} label="Through">
        <select id={`${id}-c`} value={contact} onChange={(e) => setContact(e.target.value)}>
          {allowApplication && <option value="">The application, no particular contact</option>}
          {contacts.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </Field>
    </Shell>
  );
}
