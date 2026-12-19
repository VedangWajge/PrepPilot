import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ApiError } from "../../api/client";
import { editContact, getContact, type ContactFields } from "../../api/contacts";
import type { ContactDetail } from "../../api/types";
import { CommunicationLog } from "../../components/CommunicationLog";
import { EmptyState } from "../../components/EmptyState";
import { Icon } from "../../components/Icon";
import { StatusBadge } from "../../components/StatusBadge";
import { companyLabel, formatDateTime } from "../../lib/format";
import { connectionLabel, contactTypeLabel, referralLabel } from "../../lib/contacts";
import { safeHref } from "../../lib/safeUrl";
import { describeActivity } from "../applications/activityText";
import { ContactForm } from "./ContactForm";
import styles from "./ContactPage.module.css";

const toFields = (c: ContactDetail): ContactFields => ({
  name: c.name,
  email: c.email ?? "",
  phone_e164: c.phone_e164 ?? "",
  linkedin_url: c.linkedin_url ?? "",
  company: c.company ?? "",
  designation: c.designation ?? "",
  contact_type: c.contact_type ?? "",
  notes: c.notes ?? "",
});

/** The fields that changed, so a save sends only those. */
function changed(before: ContactFields, after: ContactFields): Partial<ContactFields> {
  const out: Partial<ContactFields> = {};
  for (const key of Object.keys(before) as Array<keyof ContactFields>) {
    if (before[key].trim() !== after[key].trim()) out[key] = after[key];
  }
  return out;
}

function Back() {
  return (
    <Link to="/contacts" className={styles.back}>
      <Icon name="arrow-left" /> All contacts
    </Link>
  );
}

/** FR-14: one person, their details, the applications they are linked to, and their history. */
export function ContactPage() {
  const { id = "" } = useParams();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [editing, setEditing] = useState(false);
  const query = useQuery({ queryKey: ["contacts", "detail", id], queryFn: () => getContact(id) });

  if (query.isPending) {
    return (
      <section>
        <Back />
        <div role="status" aria-label="Loading contact" className={styles.skeleton} />
      </section>
    );
  }
  if (query.isError) {
    const missing = query.error instanceof ApiError && query.error.status === 404;
    return (
      <section>
        <Back />
        {missing ? (
          <EmptyState title="Contact not found" icon="contacts">
            <p>It may have been removed, or the address is wrong.</p>
          </EmptyState>
        ) : (
          <div role="alert" className={styles.problem}>
            <p>Couldn&apos;t load this contact. {query.error.message} Nothing was changed.</p>
            <button type="button" onClick={() => void query.refetch()}>
              Retry
            </button>
          </div>
        )}
      </section>
    );
  }

  const c = query.data;
  const linkedin = safeHref(c.linkedin_url);
  const subtitle = [c.designation, c.company].filter(Boolean).join(" at ");
  const initial = toFields(c);

  return (
    <section>
      <Back />
      <header className={styles.head}>
        <div>
          <h1>{c.name}</h1>
          <p className="muted">
            {[contactTypeLabel(c.contact_type), subtitle].filter(Boolean).join(" · ") || "No details yet"}
          </p>
        </div>
        {!editing && (
          <button type="button" onClick={() => setEditing(true)}>
            Edit
          </button>
        )}
      </header>

      <div className={styles.grid}>
        <div>
          <section className={styles.card} aria-labelledby="profile-h">
            <h2 id="profile-h">Profile</h2>
            {editing ? (
              <ContactForm
                initial={initial}
                submitLabel="Save changes"
                onCancel={() => setEditing(false)}
                onOpenExisting={(other) => {
                  setEditing(false);
                  navigate(`/contacts/${encodeURIComponent(other)}`);
                }}
                onSubmit={async (values) => {
                  const diff = changed(initial, values);
                  if (Object.keys(diff).length > 0) {
                    await editContact(c.id, diff);
                    await queryClient.invalidateQueries({ queryKey: ["contacts"] });
                    await queryClient.invalidateQueries({ queryKey: ["applications"] });
                  }
                  setEditing(false);
                }}
              />
            ) : (
              <dl className={styles.facts}>
                <dt>Email</dt>
                <dd>{c.email ? <a href={`mailto:${c.email}`}>{c.email}</a> : <span className="muted">Not set</span>}</dd>
                <dt>Phone</dt>
                <dd>{c.phone_e164 ?? <span className="muted">Not set</span>}</dd>
                <dt>LinkedIn</dt>
                <dd>
                  {linkedin ? (
                    <a href={linkedin} target="_blank" rel="noopener noreferrer">
                      Open profile<span className="sr-only"> (opens in a new tab)</span>
                    </a>
                  ) : c.linkedin_url ? (
                    <span>{c.linkedin_url}</span>
                  ) : (
                    <span className="muted">Not set</span>
                  )}
                </dd>
                <dt>Notes</dt>
                <dd className={styles.notes}>{c.notes ?? <span className="muted">None</span>}</dd>
              </dl>
            )}
          </section>
        </div>

        <div>
          <section className={styles.card} aria-labelledby="apps-h">
            <h2 id="apps-h">Applications</h2>
            {c.applications.length === 0 ? (
              <p className="muted">Not linked to any application yet. Link them from an application&apos;s Contacts tab.</p>
            ) : (
              <ul className={styles.apps}>
                {c.applications.map((a) => (
                  <li key={a.link_id}>
                    <Link to={`/applications/${encodeURIComponent(a.application_id)}`}>
                      {companyLabel(a.company)}
                      {a.role && <span className="muted"> · {a.role}</span>}
                    </Link>
                    <StatusBadge status={a.status} />
                    <p className={`${styles.linkMeta} muted`}>
                      {[
                        a.role_on_application,
                        a.referral_status !== "none" && `Referral: ${referralLabel(a.referral_status)}`,
                        a.connection_status !== "none" && connectionLabel(a.connection_status),
                      ]
                        .filter(Boolean)
                        .join(" · ") || "No referral or connection recorded"}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className={styles.card}>
            <CommunicationLog
              entries={c.communications}
              contactId={c.id}
              choices={c.applications.map((a) => ({ id: a.application_id, label: `${companyLabel(a.company)}${a.role ? ` · ${a.role}` : ""}` }))}
            />
          </section>

          <section className={styles.card} aria-labelledby="hist-h">
            <h2 id="hist-h">History</h2>
            {c.activity.length === 0 ? (
              <p className="muted">Nothing recorded yet.</p>
            ) : (
              <ol className={styles.timeline}>
                {c.activity.map((a) => (
                  <li key={a.id}>
                    <span className="muted">{formatDateTime(a.occurred_at)}</span>
                    <br />
                    {describeActivity(a)}
                  </li>
                ))}
              </ol>
            )}
          </section>
        </div>
      </div>
    </section>
  );
}
