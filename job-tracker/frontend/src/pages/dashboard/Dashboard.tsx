import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { EmptyState } from "../../components/EmptyState";
import { ClearOverdueDialog } from "../../components/FollowupDialogs";
import { useIsViewer } from "../../lib/role";
import { ApplicationPanel } from "../applications/panel/ApplicationPanel";
import { AppRows } from "./AppRows";
import styles from "./Dashboard.module.css";
import { GettingStarted } from "../start/GettingStarted";
import { PipelineStrip } from "./PipelineStrip";
import { RecentActivity } from "./RecentActivity";
import { ReviewList } from "./ReviewList";
import { StatTiles } from "./StatTiles";
import { StatusBars } from "./StatusBars";
import { useDashboard } from "./useDashboard";

/** The dashboard (FR-9): the headline numbers, what is due, what needs a look, recent activity and the status chart. Quick Add is in the top bar. */
export function Dashboard() {
  const [params, setParams] = useSearchParams();
  const openId = params.get("app");
  const query = useDashboard();
  const data = query.data;
  const [clearing, setClearing] = useState(false);
  const [cleared, setCleared] = useState<number | null>(null);
  const overdue = data?.followups.overdue ?? 0;

  const viewer = useIsViewer();
  const navigate = useNavigate();
  const setOpenId = (id: string | null) => {
    if (viewer && id) return navigate(`/applications/${id}`); // a guest gets the read-only page
    const p = new URLSearchParams(params);
    if (id) p.set("app", id);
    else p.delete("app");
    setParams(p, { replace: true });
  };

  // Closing returns focus to the row that opened the panel (after it has left the screen).
  const close = () => {
    const id = openId;
    setOpenId(null);
    setTimeout(() => document.querySelector<HTMLElement>(`[data-open-id="${CSS.escape(id ?? "")}"]`)?.focus(), 0);
  };

  return (
    <section>
      <header className={styles.pagehead}>
        <h1>Dashboard</h1>
        {data && (
          <p className={styles.today}>
            {new Date(`${data.today}T00:00:00`).toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" })}
          </p>
        )}
      </header>

      <GettingStarted />

      {query.isError && (
        <div role="alert" className={styles.problem}>
          <p>Couldn&apos;t load the dashboard numbers. Nothing was changed.</p>
          <button type="button" onClick={() => void query.refetch()}>
            Retry
          </button>
        </div>
      )}

      {query.isPending && (
        <div role="status" aria-label="Loading the dashboard" className={styles.skeletons}>
          <div className={styles.skeleton} />
          <div className={styles.skeleton} />
          <div className={styles.skeleton} />
          <div className={styles.skeleton} />
        </div>
      )}

      {data && <StatTiles data={data} />}
      {data && <div className={styles.pipeline}><PipelineStrip counts={data.by_status} /></div>}

      <div className={styles.columns}>
        <div className={styles.column}>
          <section aria-labelledby="due-heading">
            <div className={styles.heading}>
              <h2 id="due-heading">Due today</h2>
              {overdue > 0 && !viewer && (
                <button type="button" aria-haspopup="dialog" onClick={() => setClearing(true)}>
                  Clear {overdue} overdue
                </button>
              )}
            </div>
            {cleared !== null && (
              <p role="status" className={`${styles.more} muted`}>
                Cleared {cleared} overdue follow-up{cleared === 1 ? "" : "s"}. Nothing was deleted.
              </p>
            )}
            {data &&
              (data.followups.items.length === 0 ? (
                <EmptyState title="No follow-ups due" icon="check">
                  Dates you set on an application appear here when they arrive.
                </EmptyState>
              ) : (
                <AppRows items={data.followups.items} today={data.today} total={data.followups.total} onOpen={setOpenId} />
              ))}
          </section>
          {data && data.reply_received.total > 0 && (
            <section aria-labelledby="reply-heading">
              <h2 id="reply-heading">Reply received: review</h2>
              <AppRows items={data.reply_received.items} today={data.today} total={data.reply_received.total} onOpen={setOpenId} />
              <p className={`${styles.more} muted`}>
                <Link to="/followups?state=paused">Review them on the Follow-ups page</Link>
              </p>
            </section>
          )}
          <section aria-labelledby="coming-heading">
            <h2 id="coming-heading">Coming up</h2>
            {data &&
              (data.upcoming.items.length === 0 ? (
                <EmptyState title="No interviews or assessments" icon="inbox">
                  Applications at an assessment or interview stage appear here.
                </EmptyState>
              ) : (
                <AppRows items={data.upcoming.items} today={data.today} total={data.upcoming.total} onOpen={setOpenId} />
              ))}
          </section>
        </div>
        <div className={styles.column}>
          <ReviewList onOpen={setOpenId} />
          <section aria-labelledby="activity-heading">
            <h2 id="activity-heading">Recent activity</h2>
            {data && <RecentActivity items={data.recent_activity} onOpen={setOpenId} />}
          </section>
        </div>
      </div>

      {data && <StatusBars counts={data.by_status} other={data.other_status} />}

      {clearing && <ClearOverdueDialog count={overdue} onClose={() => setClearing(false)} onDone={setCleared} />}

      {openId && <ApplicationPanel key={openId} id={openId} onClose={close} />}
    </section>
  );
}
