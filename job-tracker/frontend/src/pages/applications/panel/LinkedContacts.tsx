import { useId } from "react";
import { Link } from "react-router-dom";
import type { ApplicationDetail } from "../../../api/types";
import { connectionLabel, referralLabel } from "../../../lib/contacts";
import styles from "./panel.module.css";

/** The people linked to this application, read-only. Linking and editing happen on the full page. */
export function LinkedContacts({ detail }: { detail: ApplicationDetail }) {
  const headingId = useId();
  if (detail.contacts.length === 0) return null;
  return (
    <section aria-labelledby={headingId} className={styles.section}>
      <h3 id={headingId}>Contacts</h3>
      <ul className={styles.plainList}>
        {detail.contacts.map((c) => (
          <li key={c.link_id}>
            <Link to={`/contacts/${encodeURIComponent(c.contact_id)}`}>{c.name}</Link>
            <span className="muted">
              {" "}
              {[c.role_on_application, c.referral_status !== "none" && `Referral: ${referralLabel(c.referral_status)}`, c.connection_status !== "none" && connectionLabel(c.connection_status)]
                .filter(Boolean)
                .join(" · ")}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
