import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useId, useState, type ReactNode } from "react";
import { ApiError } from "../api/client";
import {
  createDraft,
  getProviders,
  previewContext,
  sendReply,
  type Check,
  type Draft,
  type Preview,
  type PreviewItem,
  type Selection,
} from "../api/ai";
import { safeHref } from "../lib/safeUrl";
import { Dialog } from "./Dialog";
import styles from "./AiRequestDialog.module.css";

/** What the caller decides; the dialog fills in the owner's choices (what to include, edits, masking). */
export type Base = Omit<Selection, "include" | "sources_off" | "edits" | "mask" | "confirm_unmasked">;

interface Props {
  title: string;
  base: Base;
  /** The button on the last step, for example "Save as a pending summary". */
  useLabel?: string;
  /** Called with the reply as edited. Throw to show the problem and keep the dialog open. */
  onUse?: (draft: Draft, text: string) => Promise<void>;
  /** Replaces the last step, for a result that has its own actions (a message to send by hand). */
  result?: (draft: Draft) => ReactNode;
  onClose: () => void;
}

type Stage = { name: "preview" } | { name: "handoff"; draft: Draft; prompt: string; openUrl: string } | { name: "result"; draft: Draft };

export const PLACEHOLDER = /\[\[fill:[^\]]*\]\]/;
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/**
 * Spec 10.4: one AI request, previewed and approved before anything is copied. The preview shows each piece
 * of context with an Include box and editable text, and the exact masked prompt. Approving makes a draft;
 * with Claude the prompt is copied and pasted by hand, and the reply is pasted back here. Nothing is sent
 * by this app, and no step runs without a button press.
 */
export function AiRequestDialog({ title, base, useLabel, onUse, result, onClose }: Props) {
  const [stage, setStage] = useState<Stage>({ name: "preview" });
  const heading = stage.name === "preview" ? title : stage.name === "handoff" ? "Copy, paste, and bring the reply back" : "Check the reply";
  return (
    <Dialog title={heading} onClose={onClose} wide>
      {stage.name === "preview" && (
        <PreviewStep
          base={base}
          onCreated={(draft, prompt, openUrl) => setStage(prompt ? { name: "handoff", draft, prompt, openUrl } : { name: "result", draft })}
          onClose={onClose}
        />
      )}
      {stage.name === "handoff" && (
        <HandoffStep stage={stage} onReply={(draft) => setStage({ name: "result", draft })} onClose={onClose} />
      )}
      {stage.name === "result" &&
        (result ? result(stage.draft) : <ResultStep draft={stage.draft} useLabel={useLabel ?? "Save"} onUse={onUse ?? (async () => undefined)} onClose={onClose} />)}
    </Dialog>
  );
}

function PreviewStep({ base, onCreated, onClose }: { base: Base; onCreated: (d: Draft, prompt: string, openUrl: string) => void; onClose: () => void }) {
  const id = useId();
  const [include, setInclude] = useState<Record<string, boolean>>({});
  const [sourcesOff, setSourcesOff] = useState<number[]>([]);
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [mask, setMask] = useState(true);
  const [confirmed, setConfirmed] = useState(false);
  // The last answer, and the choices it was built for. It is stale until it matches the current choices.
  const [answer, setAnswer] = useState<{ key: string; preview: Preview | null; error: string | null } | null>(null);
  const [problem, setProblem] = useState<{ key: string; text: string; fallback: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [chosen, setChosen] = useState<string | null>(null);
  const queryClient = useQueryClient();
  const providers = useQuery({ queryKey: ["ai-providers"], queryFn: getProviders });
  const list = providers.data?.providers ?? [];
  // A provider that has since gone (paused after a quota limit) is not asked for: the server's default is.
  const provider = chosen !== null && list.some((p) => p.name === chosen) ? chosen : undefined;

  const selection: Selection = { ...base, include, sources_off: sourcesOff, edits, mask, confirm_unmasked: !mask && confirmed, ...(provider && { provider }) };
  const key = JSON.stringify(selection);

  useEffect(() => {
    let current = true;
    // A short pause, so typing in an edit box doesn't ask the backend on every key.
    const timer = setTimeout(() => {
      previewContext(JSON.parse(key) as Selection).then(
        (p) => current && setAnswer({ key, preview: p, error: null }),
        (e: unknown) => current && setAnswer((a) => ({ key, preview: a?.preview ?? null, error: message(e) })),
      );
    }, 250);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [key]);

  const preview = answer?.preview ?? null;
  const loading = answer?.key !== key;
  const shown = problem?.key === key ? problem : null;
  const error = shown?.text ?? answer?.error ?? null;
  // The provider could not answer: nothing was kept. The hand-off is offered, and it needs its own approval.
  const offerHandoff = shown?.fallback === true && list.some((p) => p.name === "claude_handoff");
  const useHandoff = () => {
    setChosen("claude_handoff");
    setProblem(null);
  };

  const approve = async () => {
    if (!preview || loading || busy) return;
    setBusy(true);
    setProblem(null);
    try {
      const made = await createDraft(selection, preview.prompt_sha256);
      onCreated(made.draft, made.prompt ?? "", made.open_url ?? "");
    } catch (e) {
      setProblem({ key, text: message(e), fallback: e instanceof ApiError && e.problem.fallback === "claude_handoff" });
      setBusy(false);
      if (e instanceof ApiError && e.problem.fallback) void queryClient.invalidateQueries({ queryKey: ["ai-providers"] });
    }
  };

  const toggleSource = (n: number, on: boolean) => setSourcesOff((s) => (on ? s.filter((x) => x !== n) : [...s, n]));
  const needsConfirm = !mask && !confirmed;
  const nothing = preview !== null && preview.items.every((i) => !i.include || sourcesOff.includes(i.source));
  const hidden = preview ? Object.entries(preview.masking.counts).filter(([, n]) => n > 0) : [];

  return (
    <div>
      <p className="muted">
        Nothing leaves this computer yet. Choose what goes in, check the exact text below, and approve it. This approval is for this one request only.
      </p>
      {error && (
        <p role="alert" className={styles.problem}>
          {error}
          {offerHandoff && " Nothing was sent or kept."}
        </p>
      )}
      {offerHandoff && (
        <p>
          <button type="button" onClick={useHandoff}>
            Use Claude (copy and paste) instead
          </button>{" "}
          <span className="muted">You will see the preview again and approve it again.</span>
        </p>
      )}
      {list.length > 1 && (
        <fieldset className={styles.providers}>
          <legend>Send this request to</legend>
          {list.map((p) => (
            <label key={p.name} className={styles.check}>
              <input type="radio" name={`${id}-provider`} checked={(provider ?? providers.data?.default) === p.name} onChange={() => setChosen(p.name)} />
              {p.label}
            </label>
          ))}
        </fieldset>
      )}
      {providers.data?.paused?.map((p) => (
        <p key={p.name} role="note" className="muted">
          {p.label} is switched off until {new Date(p.until).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}. {p.reason}
        </p>
      ))}
      {!preview ? (
        <p role="status">{loading ? "Building the preview…" : "No preview."}</p>
      ) : (
        <>
          {preview.sources.map((s) => (
            <section key={s.source} className={styles.source} aria-label={`Source ${s.source}: ${s.label}`}>
              {s.available ? (
                s.total > 0 && (
                  <label className={styles.sourceHead}>
                    <input type="checkbox" checked={!sourcesOff.includes(s.source)} onChange={(e) => toggleSource(s.source, e.target.checked)} />
                    <strong>{s.label}</strong>
                    <span className="muted">
                      {s.included} of {s.total}
                    </span>
                  </label>
                )
              ) : (
                <p className={styles.unavailable}>
                  <strong>{s.label}</strong> <span className="muted">is not available: {s.reason}</span>
                </p>
              )}
              {s.on &&
                preview.items
                  .filter((i) => i.source === s.source)
                  .map((item) => (
                    <Item
                      key={item.id}
                      item={item}
                      edited={edits[item.id]}
                      onInclude={(on) => setInclude((m) => ({ ...m, [item.id]: on }))}
                      onEdit={(text) => setEdits((m) => ({ ...m, [item.id]: text }))}
                      onUndo={() =>
                        setEdits((m) => Object.fromEntries(Object.entries(m).filter(([k]) => k !== item.id)))
                      }
                    />
                  ))}
            </section>
          ))}

          <section className={styles.block} aria-label="Masking">
            <label className={styles.check}>
              <input type="checkbox" checked={mask} onChange={(e) => { setMask(e.target.checked); setConfirmed(false); }} />
              Hide names, email addresses and links before sending (recommended)
            </label>
            {mask ? (
              <p className="muted">
                {hidden.length > 0 ? `Hidden in this request: ${hidden.map(([k, n]) => `${k} ${n}`).join(", ")}. ` : ""}
                {preview.masking.note}
              </p>
            ) : (
              <>
                <p role="note" className={styles.warn}>
                  {preview.masking.unmasked_warning?.text}
                </p>
                <label className={styles.check}>
                  <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
                  I understand, send this one request without hiding them
                </label>
              </>
            )}
          </section>

          <label className={styles.promptLabel} htmlFor={`${id}-prompt`}>
            The exact text that will be {preview.provider.requires_handoff ? "copied for" : "sent to"} {preview.provider.label}
          </label>
          <textarea id={`${id}-prompt`} className={styles.prompt} readOnly rows={8} value={preview.prompt} />
          <p className="muted">
            {preview.provider.requires_handoff
              ? "You copy this into Claude yourself. This app sends nothing."
              : `This text leaves this computer only when you press the button below, and goes to ${preview.provider.label}.`}
          </p>
        </>
      )}
      <div className={styles.actions}>
        <button type="button" onClick={onClose}>
          Cancel
        </button>
        <button type="button" className="btn-primary" disabled={!preview || loading || busy || nothing || needsConfirm} onClick={() => void approve()}>
          {busy ? (preview?.provider.requires_handoff === false ? "Sending…" : "Approving…") : `${preview?.provider.requires_handoff === false ? "Approve and send to" : "Approve and continue with"} ${preview?.provider.label ?? "the provider"}`}
        </button>
      </div>
      {nothing && <p className="muted">Include at least one item.</p>}
    </div>
  );
}

function Item({ item, edited, onInclude, onEdit, onUndo }: { item: PreviewItem; edited: string | undefined; onInclude: (on: boolean) => void; onEdit: (t: string) => void; onUndo: () => void }) {
  const id = useId();
  return (
    <div className={styles.item}>
      <label className={styles.check}>
        <input type="checkbox" checked={item.include} onChange={(e) => onInclude(e.target.checked)} />
        <span>
          {item.label}
          {item.date ? ` · ${item.date}` : ""}
          {item.most_recent ? " · most recent" : ""}
        </span>
      </label>
      <p className={`${styles.excerpt} muted`}>{item.excerpt}</p>
      <details>
        <summary>Edit what is sent for this item</summary>
        <label htmlFor={`${id}-text`} className="muted">
          Only the outgoing text changes. What you saved stays as it was.
        </label>
        <textarea id={`${id}-text`} rows={4} value={edited ?? item.text} onChange={(e) => onEdit(e.target.value)} />
        {edited !== undefined && (
          <button type="button" className="btn-quiet" onClick={onUndo}>
            Undo my edit
          </button>
        )}
      </details>
    </div>
  );
}

function HandoffStep({ stage, onReply, onClose }: { stage: { draft: Draft; prompt: string; openUrl: string }; onReply: (d: Draft) => void; onClose: () => void }) {
  const id = useId();
  const [copied, setCopied] = useState<"yes" | "no" | null>(null);
  const [reply, setReply] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const href = safeHref(stage.openUrl);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(stage.prompt);
      setCopied("yes");
    } catch {
      setCopied("no");
    }
  };
  const submit = async () => {
    if (busy || !reply.trim()) return;
    setBusy(true);
    setError(null);
    try {
      onReply(await sendReply(stage.draft.id, reply));
    } catch (e) {
      setError(message(e));
      setBusy(false);
    }
  };

  return (
    <div>
      <ol className={styles.steps}>
        <li>
          <button type="button" onClick={() => void copy()}>
            Copy prompt for Claude
          </button>
          <span role="status" className="muted">
            {copied === "yes" && " Copied."}
            {copied === "no" && " Couldn't copy. Select the text below and copy it yourself."}
          </span>
          <textarea aria-label="The approved prompt" className={styles.prompt} readOnly rows={5} value={stage.prompt} />
        </li>
        <li>
          {href ? (
            <a href={href} target="_blank" rel="noopener noreferrer">
              Open Claude (opens in a new tab)
            </a>
          ) : (
            <span>Open Claude in your browser.</span>
          )}{" "}
          and paste the prompt there.
        </li>
        <li>
          <label htmlFor={`${id}-reply`}>Paste Claude's reply here</label>
          <textarea id={`${id}-reply`} rows={7} value={reply} onChange={(e) => setReply(e.target.value)} />
          <span className={`${styles.hint} muted`}>Names, emails and links that were hidden are put back here, on this computer.</span>
        </li>
      </ol>
      {error && (
        <p role="alert" className={styles.problem}>
          {error}
        </p>
      )}
      <div className={styles.actions}>
        <button type="button" onClick={onClose}>
          Close
        </button>
        <button type="button" className="btn-primary" disabled={busy || !reply.trim()} onClick={() => void submit()}>
          {busy ? "Checking…" : "Use this reply"}
        </button>
      </div>
      <p className="muted">If you close this, the approved request stays unfinished. Nothing was saved from it.</p>
    </div>
  );
}

/** What the check found in a reply that is not in the owner's records. */
export function CheckNote({ check }: { check: Check | null }) {
  if (!check || check.flags.length === 0) return null;
  return (
    <div role="note" className={styles.warn}>
      <p>These are not in your records. Check them before you rely on the text:</p>
      <ul>
        {check.flags.map((f, i) => (
          <li key={`${f.kind}-${f.value}-${i}`}>
            {f.kind}: “{f.value}”
          </li>
        ))}
      </ul>
    </div>
  );
}

function ResultStep({ draft, useLabel, onUse, onClose }: { draft: Draft; useLabel: string; onUse: NonNullable<Props["onUse"]>; onClose: () => void }) {
  const id = useId();
  const [text, setText] = useState(draft.text);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const check: Check | null = draft.check;
  const open = PLACEHOLDER.test(text);

  const submit = async () => {
    if (busy || !text.trim() || open) return;
    setBusy(true);
    setError(null);
    try {
      await onUse(draft, text);
      onClose();
    } catch (e) {
      setError(message(e));
      setBusy(false);
    }
  };

  return (
    <div>
      <CheckNote check={check} />
      {open && (
        <p role="alert" className={styles.problem}>
          Fill in or remove the [[fill: …]] placeholders first.
        </p>
      )}
      <div className={styles.field}>
        <label htmlFor={`${id}-text`}>Reply (you can edit it)</label>
        <textarea id={`${id}-text`} rows={10} value={text} onChange={(e) => setText(e.target.value)} />
      </div>
      {error && (
        <p role="alert" className={styles.problem}>
          {error}
        </p>
      )}
      <div className={styles.actions}>
        <button type="button" onClick={onClose}>
          Close
        </button>
        <button type="button" className="btn-primary" disabled={busy || open || !text.trim()} onClick={() => void submit()}>
          {busy ? "Saving…" : useLabel}
        </button>
      </div>
    </div>
  );
}
