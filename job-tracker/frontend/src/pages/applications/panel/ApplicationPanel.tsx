import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { Link } from "react-router-dom";
import { getApplication } from "../../../api/applications";
import { Icon } from "../../../components/Icon";
import { StatusBadge } from "../../../components/StatusBadge";
import { companyLabel } from "../../../lib/format";
import { EditForm, dirtyKeys, type Draft } from "./EditForm";
import { LinkedContacts } from "./LinkedContacts";
import { ReviewSection } from "./ReviewSection";
import { StatusSection } from "./StatusSection";
import { SuggestionsSection } from "./SuggestionsSection";
import { Timeline } from "./Timeline";
import styles from "./panel.module.css";

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

interface Props {
  id: string;
  /** Called when the panel closes; the page puts focus back on the row. */
  onClose: () => void;
}

/** A modal drawer: focus stays inside, Esc closes it, and unsaved edits are never dropped silently. */
export function ApplicationPanel({ id, onClose }: Props) {
  const panel = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState<Draft>({});
  const [askingToDiscard, setAskingToDiscard] = useState(false);
  const query = useQuery({ queryKey: ["application", id], queryFn: () => getApplication(id) });
  const detail = query.data;
  const unsaved = dirtyKeys(draft).length > 0;

  useEffect(() => {
    panel.current?.focus();
  }, []);

  const requestClose = () => (unsaved ? setAskingToDiscard(true) : onClose());

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      requestClose();
      return;
    }
    if (e.key !== "Tab" || !panel.current) return;
    const items = [...panel.current.querySelectorAll<HTMLElement>(FOCUSABLE)];
    if (items.length === 0) return;
    const first = items[0];
    const last = items[items.length - 1];
    const active = document.activeElement;
    if (e.shiftKey && (active === first || active === panel.current)) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && active === last) {
      e.preventDefault();
      first.focus();
    }
  };

  return (
    <>
      <div className={styles.backdrop} onClick={requestClose} aria-hidden="true" />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby="panel-title"
        tabIndex={-1}
        className={styles.panel}
        onKeyDown={onKeyDown}
      >
        <header className={styles.header}>
          <div>
            <h2 id="panel-title">{detail ? companyLabel(detail.company) : "Application"}</h2>
            {detail && (
              <p className={styles.sub}>
                <span className="muted">{detail.role ?? "No job title"}</span>
                <StatusBadge status={detail.status} />
              </p>
            )}
          </div>
          <div className={styles.headerActions}>
            {detail && (
              <Link to={`/applications/${encodeURIComponent(detail.id)}`} className={styles.fullLink}
                onClick={(e) => {
                  // Unsaved edits are never dropped silently: ask first, as closing does.
                  if (unsaved) {
                    e.preventDefault();
                    setAskingToDiscard(true);
                  }
                }}
              >
                Open full page
              </Link>
            )}
            <button type="button" className="btn-quiet btn-icon" onClick={requestClose} aria-label="Close">
              <Icon name="x" size={18} />
            </button>
          </div>
        </header>

        {askingToDiscard && (
          <div role="alert" className={styles.confirm}>
            <p>You have unsaved changes. Discard them and close?</p>
            <button type="button" onClick={() => setAskingToDiscard(false)}>
              Keep editing
            </button>
            <button type="button" className="btn-primary" onClick={onClose}>
              Discard and close
            </button>
          </div>
        )}

        {query.isPending && (
          <div aria-busy="true" className={styles.body}>
            <p className="sr-only">Loading application</p>
            <div className={styles.skeleton} aria-hidden="true" />
            <div className={styles.skeleton} aria-hidden="true" />
          </div>
        )}
        {query.isError && (
          <div role="alert" className={`${styles.problem} ${styles.inset}`}>
            <p>{query.error.message}</p>
            <button type="button" onClick={() => void query.refetch()}>
              Retry
            </button>
          </div>
        )}
        {detail && (
          <div className={styles.body}>
            <StatusSection detail={detail} />
            <ReviewSection detail={detail} />
            <SuggestionsSection detail={detail} />
            <LinkedContacts detail={detail} />
            <EditForm detail={detail} draft={draft} setDraft={setDraft} />
            <Timeline detail={detail} />
          </div>
        )}
      </div>
    </>
  );
}
