import { useQuery } from "@tanstack/react-query";
import { useId, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { createContact, editLink, linkContact, unlinkContact } from "../../../api/contacts";
import { api } from "../../../api/client";
import type { ApplicationDetail, ContactList, LinkedContact } from "../../../api/types";
import { CommunicationLog } from "../../../components/CommunicationLog";
import { Dialog } from "../../../components/Dialog";
import { EmptyState } from "../../../components/EmptyState";
import { CONNECTION_STATUSES, REFERRAL_STATUSES, contactTypeLabel } from "../../../lib/contacts";
import { ContactForm, EMPTY_CONTACT } from "../../contacts/ContactForm";
import { Problem } from "../panel/Problem";
import { useAction } from "../panel/useAction";
import styles from "./ContactsTab.module.css";

/** One linked contact: who, and what they did for this application. Saves only what changed. */
function LinkRow({ appId, c }: { appId: string; c: LinkedContact }) {
  const base = useId();
  const [role, setRole] = useState(c.role_on_application ?? "");
  const [referral, setReferral] = useState(c.referral_status);
  const [connection, setConnection] = useState(c.connection_status);
  const [interval, setInterval] = useState(c.followup_interval_days?.toString() ?? "");
  const { run, busy, error, notice } = useAction(appId);

  // New values from the server (after a save, or a change made elsewhere) become the starting point.
  const saved = `${c.role_on_application ?? ""}|${c.referral_status}|${c.connection_status}|${c.followup_interval_days ?? ""}`;
  const [seen, setSeen] = useState(saved);
  if (seen !== saved) {
    setSeen(saved);
    setRole(c.role_on_application ?? "");
    setReferral(c.referral_status);
    setConnection(c.connection_status);
    setInterval(c.followup_interval_days?.toString() ?? "");
  }
  const days = interval.trim() === "" ? null : Number(interval);
  const validDays = days === null || (Number.isInteger(days) && days >= 1 && days <= 365);

  const changes = {
    ...(role.trim() !== (c.role_on_application ?? "") && { role_on_application: role }),
    ...(referral !== c.referral_status && { referral_status: referral }),
    ...(connection !== c.connection_status && { connection_status: connection }),
    ...(validDays && days !== (c.followup_interval_days ?? null) && { followup_interval_days: days }),
  };
  const dirty = Object.keys(changes).length > 0 && validDays;
  const meta = [contactTypeLabel(c.contact_type), [c.designation, c.company].filter(Boolean).join(" at ")].filter(Boolean).join(" · ");

  return (
    <li className={styles.card}>
      <div className={styles.who}>
        <Link to={`/contacts/${encodeURIComponent(c.contact_id)}`}>{c.name}</Link>
        {meta && <span className="muted">{meta}</span>}
      </div>
      <div className={styles.fields}>
        <div className={styles.field}>
          <label htmlFor={`${base}-role`}>Their role here</label>
          <input id={`${base}-role`} value={role} placeholder="For example, recruiter" onChange={(e) => setRole(e.target.value)} />
        </div>
        <div className={styles.field}>
          <label htmlFor={`${base}-ref`}>Referral</label>
          <select id={`${base}-ref`} value={referral} onChange={(e) => setReferral(e.target.value)}>
            {REFERRAL_STATUSES.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>
        </div>
        <div className={styles.field}>
          <label htmlFor={`${base}-conn`}>LinkedIn connection</label>
          <select id={`${base}-conn`} value={connection} onChange={(e) => setConnection(e.target.value)}>
            {CONNECTION_STATUSES.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>
        </div>
        <div className={styles.field}>
          <label htmlFor={`${base}-days`}>Follow up every (days)</label>
          <input id={`${base}-days`} type="number" inputMode="numeric" min={1} max={365} value={interval} placeholder="Default" aria-invalid={!validDays || undefined} onChange={(e) => setInterval(e.target.value)} />
        </div>
      </div>
      <Problem error={error} />
      <div className={styles.actions}>
        <span role="status" className="muted">
          {notice}
        </span>
        <button type="button" disabled={busy} onClick={() => void run(() => unlinkContact(appId, c.contact_id), `${c.name} was unlinked.`)}>
          Unlink
        </button>
        <button
          type="button"
          className="btn-primary"
          disabled={!dirty || busy}
          onClick={() => void run(() => editLink(appId, c.contact_id, changes), "Saved.")}
        >
          Save
        </button>
      </div>
    </li>
  );
}

/** Picks an existing contact that isn't linked yet. */
function LinkExisting({ detail, onDone }: { detail: ApplicationDetail; onDone: () => void }) {
  const base = useId();
  const [q, setQ] = useState("");
  const { run, busy, error } = useAction(detail.id);
  const query = useQuery({
    queryKey: ["contacts", `link:${q.trim()}`],
    queryFn: () => api<ContactList>(`/api/contacts?${new URLSearchParams({ ...(q.trim() && { q: q.trim() }), limit: "20" })}`),
  });
  const linked = new Set(detail.contacts.map((c) => c.contact_id));
  const options = (query.data?.items ?? []).filter((c) => !linked.has(c.id));

  return (
    <Dialog title="Link an existing contact" onClose={onDone} initialFocus="input">
      <div className={styles.field}>
        <label htmlFor={`${base}-q`}>Search</label>
        <input id={`${base}-q`} type="search" value={q} placeholder="Name, email or company" onChange={(e) => setQ(e.target.value)} />
      </div>
      {query.isError && <p role="alert">Couldn&apos;t load contacts. {query.error.message}</p>}
      {query.data && options.length === 0 && <p className="muted">{q.trim() ? "No unlinked contact matches." : "Every contact is already linked, or there are none yet."}</p>}
      <ul className={styles.pick}>
        {options.map((c) => (
          <li key={c.id}>
            <span>
              {c.name}
              <span className="muted"> {[c.designation, c.company].filter(Boolean).join(" at ")}</span>
            </span>
            <button
              type="button"
              disabled={busy}
              aria-label={`Link ${c.name}`}
              onClick={async () => {
                if (await run(() => linkContact(detail.id, c.id), `${c.name} was linked.`)) onDone();
              }}
            >
              Link
            </button>
          </li>
        ))}
      </ul>
      <Problem error={error} />
      <div className={styles.actions}>
        <button type="button" onClick={onDone}>
          Close
        </button>
      </div>
    </Dialog>
  );
}

/** FR-14: the people tied to this application, and what each did for it. */
export function ContactsTab({ detail }: { detail: ApplicationDetail }) {
  const [mode, setMode] = useState<"none" | "existing" | "new">("none");
  const navigate = useNavigate();
  const { run } = useAction(detail.id);

  return (
    <div className={styles.wrap}>
      <div className={styles.toolbar}>
        <button type="button" onClick={() => setMode("existing")}>
          Link existing contact
        </button>
        <button type="button" className="btn-primary" onClick={() => setMode("new")}>
          New contact
        </button>
      </div>

      {detail.legacy_contact && (
        <dl className={styles.legacy}>
          <dt>Contact (from the Sheet)</dt>
          <dd>{detail.legacy_contact}</dd>
        </dl>
      )}

      {detail.contacts.length === 0 ? (
        <EmptyState title="No linked contacts yet" icon="contacts">
          Link the recruiter, referrer or hiring manager for this job.
        </EmptyState>
      ) : (
        <ul className={styles.list}>
          {detail.contacts.map((c) => (
            <LinkRow key={c.link_id} appId={detail.id} c={c} />
          ))}
        </ul>
      )}

      <div className={styles.log}>
        <CommunicationLog
          entries={detail.communications}
          applicationId={detail.id}
          choices={detail.contacts.map((c) => ({ id: c.contact_id, label: c.name }))}
        />
      </div>

      {mode === "existing" && <LinkExisting detail={detail} onDone={() => setMode("none")} />}
      {mode === "new" && (
        <Dialog title="New contact" onClose={() => setMode("none")} initialFocus="input">
          <ContactForm
            initial={{ ...EMPTY_CONTACT, company: detail.company.startsWith("(") ? "" : detail.company }}
            submitLabel="Add and link"
            onCancel={() => setMode("none")}
            onOpenExisting={(id) => {
              setMode("none");
              navigate(`/contacts/${encodeURIComponent(id)}`);
            }}
            onSubmit={async (values) => {
              const created = await createContact(values);
              const updated = await run(() => linkContact(detail.id, created.id), `${created.name} was added and linked.`);
              if (!updated) throw new Error(`${created.name} was added, but linking failed. Link them from "Link existing contact".`);
              setMode("none");
            }}
          />
        </Dialog>
      )}
    </div>
  );
}
