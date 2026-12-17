import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { getApplication } from "../../../api/applications";
import { ApiError } from "../../../api/client";
import { EmptyState } from "../../../components/EmptyState";
import { Icon } from "../../../components/Icon";
import { StatusBadge } from "../../../components/StatusBadge";
import { StatusChip } from "../../../components/StatusChip";
import { Tabs, type TabItem } from "../../../components/Tabs";
import { companyLabel, formatDateTime } from "../../../lib/format";
import { EditForm, dirtyKeys, type Draft } from "../panel/EditForm";
import { ReviewSection } from "../panel/ReviewSection";
import { StatusSection } from "../panel/StatusSection";
import { SuggestionsSection } from "../panel/SuggestionsSection";
import { Timeline } from "../panel/Timeline";
import styles from "./ApplicationPage.module.css";

const TAB_IDS = ["overview", "timeline", "contacts", "notes", "prep"] as const;
type TabId = (typeof TAB_IDS)[number];
const isTab = (v: string | null): v is TabId => TAB_IDS.includes(v as TabId);

/** FR-13: one application with all of its data. The same edit, status and review actions as the side panel. */
export function ApplicationPage() {
  const { id = "" } = useParams();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const [draft, setDraft] = useState<Draft>({});
  const [leaving, setLeaving] = useState(false);
  const query = useQuery({ queryKey: ["application", id], queryFn: () => getApplication(id) });
  const detail = query.data;
  const unsaved = dirtyKeys(draft).length > 0;
  const tab: TabId = isTab(params.get("tab")) ? (params.get("tab") as TabId) : "overview";

  // Closing the browser tab or reloading also asks first when there are unsaved edits.
  useEffect(() => {
    if (!unsaved) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsaved]);

  const selectTab = (next: string) => {
    const p = new URLSearchParams(params);
    if (next === "overview") p.delete("tab");
    else p.set("tab", next);
    setParams(p, { replace: true });
  };

  const back = (
    <Link
      to="/applications"
      className={styles.back}
      onClick={(e) => {
        if (unsaved) {
          e.preventDefault();
          setLeaving(true);
        }
      }}
    >
      <Icon name="arrow-left" size={16} />
      Applications
    </Link>
  );

  if (query.isError) {
    const missing = query.error instanceof ApiError && query.error.status === 404;
    return (
      <section>
        {back}
        {missing ? (
          <EmptyState title="Application not found">It may have been removed. Go back to the list to pick another.</EmptyState>
        ) : (
          <div role="alert" className={styles.problem}>
            <p>{query.error.message}</p>
            <button type="button" onClick={() => void query.refetch()}>
              Retry
            </button>
          </div>
        )}
      </section>
    );
  }

  if (!detail) {
    return (
      <section aria-busy="true">
        {back}
        <h1>Application</h1>
        <p className="sr-only">Loading application</p>
        <div className={styles.skeleton} aria-hidden="true" />
      </section>
    );
  }

  const tabs: TabItem[] = [
    {
      id: "overview",
      label: "Overview",
      panel: (
        <div className={styles.overview}>
          <div className={styles.main}>
            <EditForm detail={detail} draft={draft} setDraft={setDraft} groups={["Job", "Dates", "Job description"]} showSheetData={false} inline />
          </div>
          <aside className={styles.aside} aria-label="Status and review">
            <StatusSection detail={detail} />
            <ReviewSection detail={detail} />
            <SuggestionsSection detail={detail} />
          </aside>
        </div>
      ),
    },
    { id: "timeline", label: "Timeline", panel: <Timeline detail={detail} /> },
    {
      id: "contacts",
      label: "Contacts",
      panel: (
        <div className={styles.narrow}>
          {detail.legacy_contact && (
            <dl className={styles.facts}>
              <dt>Contact (from the Sheet)</dt>
              <dd>{detail.legacy_contact}</dd>
            </dl>
          )}
          <EmptyState title="No linked contacts yet" icon="inbox">
            Contacts, referrals and the communication log arrive with the contacts feature.
          </EmptyState>
        </div>
      ),
    },
    {
      id: "notes",
      label: "Notes",
      panel: (
        <div className={styles.narrow}>
          <EditForm detail={detail} draft={draft} setDraft={setDraft} groups={["Notes"]} showSheetData={false} inline />
          <section aria-labelledby="sheet-notes" className={styles.sheetNotes}>
            <h3 id="sheet-notes">Sheet notes (historical)</h3>
            {detail.sheet_notes ? (
              <p className={styles.preserved}>{detail.sheet_notes}</p>
            ) : (
              <p className="muted">The Sheet has no notes for this application.</p>
            )}
            <p className="muted">Read-only. The app never changes the Sheet.</p>
          </section>
        </div>
      ),
    },
    {
      id: "prep",
      label: "Interview prep",
      hint: "Coming soon",
      panel: (
        <div className={styles.narrow}>
          <EmptyState title="Interview preparation is coming soon" icon="inbox">
            Preparation for this application will live here in a later phase.
          </EmptyState>
        </div>
      ),
    },
  ];

  return (
    <section>
      {back}
      <header className={styles.header}>
        <h1>{companyLabel(detail.company)}</h1>
        <div className={styles.sub}>
          <span className="muted">{detail.role ?? "No job title"}</span>
          <StatusBadge status={detail.status} />
          {detail.needs_review && <StatusChip kind="warning" label="Needs review" />}
          <span className="muted">Updated {formatDateTime(detail.updated_at)}</span>
        </div>
      </header>

      {leaving && (
        <div role="alert" className={styles.confirm}>
          <p>You have unsaved changes. Discard them and go back to the list?</p>
          <button type="button" onClick={() => setLeaving(false)}>
            Keep editing
          </button>
          <button type="button" className="btn-primary" onClick={() => navigate("/applications")}>
            Discard and leave
          </button>
        </div>
      )}

      <Tabs label="Application sections" tabs={tabs} selected={tab} onSelect={selectTab} />
    </section>
  );
}
