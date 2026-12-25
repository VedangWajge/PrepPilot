import { useQueryClient } from "@tanstack/react-query";
import { useId, useMemo, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { saveSummary } from "../api/ai";
import { logCommunication } from "../api/communications";
import type { CommunicationEntry } from "../api/types";
import { CHANNELS, DIRECTIONS, channelLabel, directionLabel, toLocalInput } from "../lib/communications";
import { formatDateTime } from "../lib/format";
import { AiRequestDialog } from "./AiRequestDialog";
import { Dialog } from "./Dialog";
import { SummaryBlock } from "./SummaryActions";
import styles from "./CommunicationLog.module.css";

export interface Choice {
  id: string;
  label: string;
}

interface Props {
  entries: CommunicationEntry[];
  /** The page this log is on: one of the two is set. */
  applicationId?: string;
  contactId?: string;
  /** On an application page: the people linked to it. On a contact page: the applications they are linked to. */
  choices: Choice[];
}

/** FR-15, FR-16: log a message or call, and read what was logged. The text is shown exactly as saved. */
export function CommunicationLog({ entries, applicationId, contactId, choices }: Props) {
  const queryClient = useQueryClient();
  const [form, setForm] = useState<{ corrects: CommunicationEntry | null } | null>(null);
  const [summarise, setSummarise] = useState<CommunicationEntry | null>(null);
  const onApplication = applicationId !== undefined;
  const labelOf = useMemo(() => new Map(choices.map((c) => [c.id, c.label])), [choices]);
  const byId = useMemo(() => new Map(entries.map((e) => [e.id, e])), [entries]);
  const corrected = useMemo(() => new Set(entries.map((e) => e.corrects_id).filter(Boolean)), [entries]);

  return (
    <section aria-labelledby="comm-h" className={styles.wrap}>
      <div className={styles.head}>
        <h3 id="comm-h">Communications</h3>
        <button type="button" onClick={() => setForm({ corrects: null })}>
          Log communication
        </button>
      </div>

      {entries.length === 0 ? (
        <p className="muted">Nothing logged yet. Log a message, call or meeting to keep its exact words.</p>
      ) : (
        <ol className={styles.list}>
          {entries.map((e) => {
            const original = e.corrects_id ? byId.get(e.corrects_id) : undefined;
            const who = onApplication
              ? e.contact_id && <Link to={`/contacts/${encodeURIComponent(e.contact_id)}`}>{e.contact_name ?? "A contact"}</Link>
              : e.application_id && (
                  <Link to={`/applications/${encodeURIComponent(e.application_id)}`}>{labelOf.get(e.application_id) ?? "An application"}</Link>
                );
            return (
              <li key={e.id} className={styles.entry}>
                <div className={styles.meta}>
                  <span>{formatDateTime(e.occurred_at)}</span>
                  <span className="muted">
                    {channelLabel(e.channel)} · {directionLabel(e.direction)}
                  </span>
                  {who}
                  {e.corrects_id && <span className={styles.tag}>Correction{original ? ` of ${formatDateTime(original.occurred_at)}` : ""}</span>}
                  {corrected.has(e.id) && <span className={styles.tag}>Corrected below</span>}
                </div>
                <p className={styles.text}>{e.original_text}</p>
                {e.summaries.map((s) => (
                  <SummaryBlock key={s.id} summary={s} when={formatDateTime(e.occurred_at)} />
                ))}
                <button type="button" className="btn-quiet" onClick={() => setSummarise(e)} aria-label={`Summarise the entry from ${formatDateTime(e.occurred_at)}`}>
                  Summarise
                </button>
                <button type="button" className="btn-quiet" onClick={() => setForm({ corrects: e })} aria-label={`Correct this entry from ${formatDateTime(e.occurred_at)}`}>
                  Correct this
                </button>
              </li>
            );
          })}
        </ol>
      )}

      {summarise && (
        <AiRequestDialog
          title="Summarise this entry"
          base={{ kind: "summary", communication_id: summarise.id }}
          useLabel="Save as a pending summary"
          onUse={async (draft, text) => {
            await saveSummary(summarise.id, draft.id, text);
            await queryClient.invalidateQueries({ queryKey: ["application"] });
            await queryClient.invalidateQueries({ queryKey: ["contacts"] });
          }}
          onClose={() => setSummarise(null)}
        />
      )}

      {form && (
        <LogForm
          corrects={form.corrects}
          applicationId={applicationId}
          contactId={contactId}
          choices={choices}
          onClose={() => setForm(null)}
        />
      )}
    </section>
  );
}

function LogForm({
  corrects,
  applicationId,
  contactId,
  choices,
  onClose,
}: {
  corrects: CommunicationEntry | null;
  applicationId?: string;
  contactId?: string;
  choices: Choice[];
  onClose: () => void;
}) {
  const base = useId();
  const queryClient = useQueryClient();
  const onApplication = applicationId !== undefined;
  const [channel, setChannel] = useState(corrects?.channel ?? "email");
  const [direction, setDirection] = useState(corrects?.direction ?? "unknown");
  const [when, setWhen] = useState(() => toLocalInput(new Date(corrects ? corrects.occurred_at : Date.now())));
  const [other, setOther] = useState("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || !text.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await logCommunication({
        // A correction stays with whatever the original belonged to.
        application_id: corrects ? corrects.application_id : (applicationId ?? (other || null)),
        contact_id: corrects ? corrects.contact_id : (contactId ?? (other || null)),
        channel,
        direction,
        occurred_at: new Date(when).toISOString(),
        original_text: text,
        ...(corrects && { corrects_id: corrects.id }),
      });
      await queryClient.invalidateQueries({ queryKey: ["application"] });
      await queryClient.invalidateQueries({ queryKey: ["contacts"] });
      await queryClient.invalidateQueries({ queryKey: ["applications"] });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err : new Error(String(err)));
      setBusy(false);
    }
  };

  return (
    <Dialog title={corrects ? "Correct a logged entry" : "Log communication"} onClose={onClose} initialFocus="textarea">
      <form onSubmit={(e) => void submit(e)}>
        {corrects && (
          <p className="muted">
            The original is kept as it was. This is saved as a new entry marked as a correction of the one from{" "}
            {formatDateTime(corrects.occurred_at)}.
          </p>
        )}
        <div className={styles.field}>
          <label htmlFor={`${base}-text`}>{onApplication || contactId ? "What was said" : "Text"} *</label>
          <textarea id={`${base}-text`} rows={6} value={text} onChange={(e) => setText(e.target.value)} />
          <span className={`${styles.hint} muted`}>Saved exactly as you type or paste it, and it cannot be edited later.</span>
        </div>
        <div className={styles.pair}>
          <div className={styles.field}>
            <label htmlFor={`${base}-channel`}>Channel</label>
            <select id={`${base}-channel`} value={channel} onChange={(e) => setChannel(e.target.value)}>
              {CHANNELS.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>
          <div className={styles.field}>
            <label htmlFor={`${base}-direction`}>Direction</label>
            <select id={`${base}-direction`} value={direction} onChange={(e) => setDirection(e.target.value)}>
              {DIRECTIONS.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className={styles.field}>
          <label htmlFor={`${base}-when`}>When</label>
          <input id={`${base}-when`} type="datetime-local" value={when} max={toLocalInput(new Date())} required onChange={(e) => setWhen(e.target.value)} />
        </div>
        {!corrects && (
          <div className={styles.field}>
            <label htmlFor={`${base}-other`}>{onApplication ? "With" : "About"}</label>
            <select id={`${base}-other`} value={other} onChange={(e) => setOther(e.target.value)}>
              <option value="">{onApplication ? "No particular contact" : "No particular application"}</option>
              {choices.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>
        )}
        {error && (
          <p role="alert" className={styles.problem}>
            {error.message} Nothing was saved.
          </p>
        )}
        <div className={styles.actions}>
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn-primary" disabled={busy || !text.trim()}>
            {busy ? "Saving…" : corrects ? "Save correction" : "Save entry"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
