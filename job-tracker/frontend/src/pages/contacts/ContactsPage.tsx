import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { createContact } from "../../api/contacts";
import { api } from "../../api/client";
import type { ContactList } from "../../api/types";
import { Dialog } from "../../components/Dialog";
import { EmptyState } from "../../components/EmptyState";
import { Icon } from "../../components/Icon";
import { CONTACT_TYPES, contactTypeLabel } from "../../lib/contacts";
import { ContactForm, EMPTY_CONTACT } from "./ContactForm";
import styles from "./ContactsPage.module.css";

const SEARCH_DELAY_MS = 250;

/** The contacts directory (FR-14): one row per real person, searchable, filtered by type. */
export function ContactsPage() {
  const [params, setParams] = useSearchParams();
  const q = params.get("q") ?? "";
  const rawType = params.get("type") ?? "";
  const type = CONTACT_TYPES.some((t) => t.value === rawType) ? rawType : "";
  const [search, setSearch] = useState(q);
  const [adding, setAdding] = useState(false);
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const update = (next: { q: string; type: string }) => {
    const p = new URLSearchParams();
    if (next.q) p.set("q", next.q);
    if (next.type) p.set("type", next.type);
    setParams(p, { replace: true });
  };

  // The search box types freely; the list follows once typing pauses.
  useEffect(() => {
    if (search.trim() === q) return;
    const timer = setTimeout(() => update({ q: search.trim(), type }), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, q]);

  const apiQuery = new URLSearchParams();
  if (q) apiQuery.set("q", q);
  if (type) apiQuery.set("contact_type", type);
  const query = useQuery({
    queryKey: ["contacts", apiQuery.toString()],
    queryFn: () => api<ContactList>(`/api/contacts?${apiQuery.toString()}`),
    placeholderData: (previous) => previous,
  });
  const data = query.data;
  const filtered = q !== "" || type !== "";

  const clear = () => {
    setSearch("");
    update({ q: "", type: "" });
  };

  return (
    <section>
      <div className={styles.head}>
        <h1>Contacts</h1>
        <button type="button" className="btn-primary" onClick={() => setAdding(true)}>
          <Icon name="plus" />
          Add contact
        </button>
      </div>

      <div className={styles.toolbar}>
        <label className={styles.search}>
          <span className="sr-only">Search name, email, company or designation</span>
          <Icon name="search" />
          <input
            type="search"
            placeholder="Search name, email, company"
            value={search}
            maxLength={200}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
        <label className={styles.type}>
          <span className="sr-only">Type</span>
          <select value={type} onChange={(e) => update({ q, type: e.target.value })} aria-label="Type">
            <option value="">All types</option>
            {CONTACT_TYPES.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </select>
        </label>
        {(filtered || search !== "") && (
          <button type="button" className="btn-quiet" onClick={clear}>
            Clear filters
          </button>
        )}
      </div>

      <p className={`${styles.meta} muted`} aria-live="polite">
        {data && `${data.total} ${data.total === 1 ? "contact" : "contacts"}`}
      </p>

      {query.isPending && (
        <div role="status" aria-label="Loading contacts" className={styles.skeleton} />
      )}

      {query.isError && (
        <div role="alert" className={styles.problem}>
          <p>Couldn&apos;t load the contacts. {query.error.message} Nothing was changed.</p>
          <button type="button" onClick={() => void query.refetch()}>
            Retry
          </button>
        </div>
      )}

      {data && data.items.length === 0 && (
        <EmptyState title={filtered ? "No contacts match" : "No contacts yet"} icon="contacts">
          {filtered ? (
            <button type="button" onClick={clear}>
              Clear filters
            </button>
          ) : (
            <p>Add the recruiters, referrers and hiring managers you talk to, then link them to applications.</p>
          )}
        </EmptyState>
      )}

      {data && data.items.length > 0 && (
        <div className={styles.wrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th scope="col">Name</th>
                <th scope="col">Type</th>
                <th scope="col">Company</th>
                <th scope="col">Email</th>
                <th scope="col" className={styles.num}>
                  Applications
                </th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((c) => (
                <tr key={c.id}>
                  <th scope="row" className={styles.name}>
                    <Link to={`/contacts/${encodeURIComponent(c.id)}`}>{c.name}</Link>
                    {c.designation && <span className={`${styles.sub} muted`}>{c.designation}</span>}
                  </th>
                  <td>{contactTypeLabel(c.contact_type) || <span className="muted">Not set</span>}</td>
                  <td className={styles.wrapok}>{c.company ?? <span className="muted">—</span>}</td>
                  <td>
                    {c.email ? (
                      <span className={styles.clip} title={c.email}>
                        {c.email}
                      </span>
                    ) : (
                      <span className="muted">—</span>
                    )}
                  </td>
                  <td className={`${styles.num} num`}>{c.linked_applications}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {adding && (
        <Dialog title="Add contact" onClose={() => setAdding(false)} initialFocus="input">
          <ContactForm
            initial={EMPTY_CONTACT}
            submitLabel="Add contact"
            onCancel={() => setAdding(false)}
            onOpenExisting={(id) => {
              setAdding(false);
              navigate(`/contacts/${encodeURIComponent(id)}`);
            }}
            onSubmit={async (values) => {
              const saved = await createContact(values);
              void queryClient.invalidateQueries({ queryKey: ["contacts"] });
              setAdding(false);
              navigate(`/contacts/${encodeURIComponent(saved.id)}`);
            }}
          />
        </Dialog>
      )}
    </section>
  );
}
