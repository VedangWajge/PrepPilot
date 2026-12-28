import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useState, type FormEvent } from "react";
import { clearGeminiKey, getGemini, putGemini, putPreferredProvider, setGeminiKey, type GeminiStatus } from "../api/ai";
import { StatusChip } from "../components/StatusChip";
import { formatDate, todayInIndia } from "../lib/format";
import styles from "./Settings.module.css";
import gem from "./GeminiSettings.module.css";

const TERMS_URL = "https://ai.google.dev/gemini-api/terms";
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/**
 * FR-30 and decision C1: Gemini is off until there is a key, a model name, and a record that the owner checked
 * Google's current data-use terms and found them acceptable. The key is write-only: it goes to the keyring and
 * the page can only ever see whether one is set.
 */
export function GeminiSettings() {
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: ["gemini-settings"], queryFn: getGemini });
  const [error, setError] = useState<string | null>(null);
  const [saying, setSaying] = useState("");

  const run = async (work: () => Promise<GeminiStatus>, done: string) => {
    setError(null);
    setSaying("");
    try {
      queryClient.setQueryData(["gemini-settings"], await work());
      await queryClient.invalidateQueries({ queryKey: ["ai-providers"] });
      setSaying(done);
      return true;
    } catch (e) {
      setError(message(e));
      return false;
    }
  };

  const s = query.data;
  return (
    <div className={styles.row}>
      <dt>
        Gemini (Google)
        <span className={`${styles.hint} muted`}>An AI that writes drafts for you. Off until everything below is done.</span>
      </dt>
      <dd>
        {query.isError && <span role="alert">Couldn&apos;t load it. {query.error.message}</span>}
        {s && (
          <>
            <p className={gem.status}>
              {s.available ? (
                <StatusChip kind="good" label="On" />
              ) : s.enabled && s.paused_until ? (
                <StatusChip kind="warning" label={`Paused until ${new Date(s.paused_until).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}`} />
              ) : (
                <StatusChip kind="warning" label="Off" />
              )}{" "}
              {s.missing.length > 0 && <span className="muted">Still needed: {s.missing.join("; ")}.</span>}
            </p>
            <KeyForm status={s} onSave={(k) => run(() => setGeminiKey(k), "Key saved.")} onClear={() => void run(clearGeminiKey, "Key removed.")} />
            <ModelForm status={s} onSave={(m) => run(() => putGemini({ model: m }), "Model saved.")} />
            <TermsForm status={s} onSave={(day, outcome) => run(() => putGemini({ terms: { checked_on: day, outcome } }), "Recorded.")} />
            {s.enabled && (
              <PreferredForm status={s} onSave={(first) => run(() => putPreferredProvider(first), "Saved.")} />
            )}
          </>
        )}
        <p role="status" className="muted">
          {saying}
        </p>
        {error && <p role="alert">{error} Nothing was changed.</p>}
      </dd>
    </div>
  );
}

function KeyForm({ status, onSave, onClear }: { status: GeminiStatus; onSave: (k: string) => Promise<boolean>; onClear: () => void }) {
  const id = useId();
  const [value, setValue] = useState("");
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (await onSave(value)) setValue("");
  };
  return (
    <form className={gem.block} onSubmit={(e) => void submit(e)}>
      <label htmlFor={id}>API key</label>
      <span className={`${styles.hint} muted`}>
        Kept in this computer&apos;s secure store (the OS keyring). It is never shown again, never saved in the app&apos;s data, and never sent to the page.
      </span>
      <div className={styles.inline}>
        <input id={id} type="password" autoComplete="off" spellCheck={false} className={gem.wide} placeholder={status.key_set ? "A key is stored. Paste a new one to replace it." : "Paste the key"} value={value} onChange={(e) => setValue(e.target.value)} />
        <button type="submit" disabled={value.trim() === ""}>
          {status.key_set ? "Replace key" : "Save key"}
        </button>
        {status.key_set && (
          <button type="button" className="btn-quiet" onClick={onClear}>
            Remove key
          </button>
        )}
      </div>
    </form>
  );
}

function ModelForm({ status, onSave }: { status: GeminiStatus; onSave: (m: string) => Promise<boolean> }) {
  const id = useId();
  const [draft, setDraft] = useState<string | null>(null);
  const value = draft ?? status.model ?? "";
  return (
    <form
      className={gem.block}
      onSubmit={(e) => {
        e.preventDefault();
        void onSave(value.trim()).then((ok) => ok && setDraft(null));
      }}
    >
      <label htmlFor={id}>Model name</label>
      <span className={`${styles.hint} muted`}>The free-tier model you want to use, as Google names it. The app does not pick one for you.</span>
      <div className={styles.inline}>
        <input id={id} className={gem.wide} spellCheck={false} value={value} onChange={(e) => setDraft(e.target.value)} />
        <button type="submit" disabled={value.trim() === "" || value.trim() === status.model}>
          Save model
        </button>
      </div>
    </form>
  );
}

function TermsForm({ status, onSave }: { status: GeminiStatus; onSave: (day: string, outcome: "ok" | "not_ok") => Promise<boolean> }) {
  const id = useId();
  const today = todayInIndia();
  const [day, setDay] = useState(today);
  const [outcome, setOutcome] = useState<"ok" | "not_ok">("ok");
  return (
    <form
      className={gem.block}
      onSubmit={(e) => {
        e.preventDefault();
        void onSave(day, outcome);
      }}
    >
      <fieldset className={gem.fieldset}>
        <legend>Google&apos;s terms, checked</legend>
        <span className={`${styles.hint} muted`}>
          Before Gemini is used, read Google&apos;s{" "}
          <a href={TERMS_URL} target="_blank" rel="noopener noreferrer">
            current terms for the Gemini API (opens in a new tab)
          </a>
          , especially whether Google may use what you send. Everything in a request goes to Google. Record the day you checked and what you found, and check again if the terms change.
        </span>
        {status.terms && (
          <p>
            Last recorded: <span className="num">{formatDate(status.terms.checked_on)}</span>, {status.terms.outcome === "ok" ? "acceptable" : "not acceptable"}.
          </p>
        )}
        <div className={styles.inline}>
          <label htmlFor={`${id}-day`}>Day checked</label>
          <input id={`${id}-day`} type="date" max={today} required value={day} onChange={(e) => setDay(e.target.value)} className={gem.date} />
        </div>
        <label className={gem.choice}>
          <input type="radio" name={`${id}-outcome`} checked={outcome === "ok"} onChange={() => setOutcome("ok")} />
          The terms are acceptable to me
        </label>
        <label className={gem.choice}>
          <input type="radio" name={`${id}-outcome`} checked={outcome === "not_ok"} onChange={() => setOutcome("not_ok")} />
          They are not acceptable, keep Gemini off
        </label>
        <button type="submit" disabled={day === "" || day > today}>
          Record
        </button>
      </fieldset>
    </form>
  );
}

function PreferredForm({ status, onSave }: { status: GeminiStatus; onSave: (first: "gemini" | "claude_handoff") => Promise<boolean> }) {
  const id = useId();
  return (
    <div className={gem.block}>
      <label htmlFor={id}>Use first</label>
      <select id={id} value={status.order[0]} onChange={(e) => void onSave(e.target.value as "gemini" | "claude_handoff")}>
        <option value="gemini">Gemini (Google)</option>
        <option value="claude_handoff">Claude (copy and paste)</option>
      </select>
      <span className={`${styles.hint} muted`}>Every request is still previewed and approved one at a time, and the button names who receives it.</span>
    </div>
  );
}
