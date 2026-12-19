import { useQuery } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { listFollowups, type FollowupState } from "../../api/followups";
import { EmptyState } from "../../components/EmptyState";
import { FollowupCard } from "../../components/FollowupCard";
import styles from "./FollowupsPage.module.css";

const VIEWS: Array<{ state: FollowupState; label: string; empty: string; hint: string }> = [
  { state: "due", label: "Due", empty: "No follow-ups due", hint: "Follow-ups appear here on the day they are due, and stay until you deal with them." },
  { state: "upcoming", label: "Upcoming", empty: "Nothing coming up", hint: "Schedule a follow-up from an application." },
  { state: "paused", label: "Reply received", empty: "No replies to review", hint: "When a contact replies after your last message, their follow-up waits here." },
  { state: "history", label: "History", empty: "No finished follow-ups yet", hint: "Done and cancelled follow-ups are kept here." },
];

/** FR-20 and FR-21: what to chase today, what is coming, replies to review, and what is finished. */
export function FollowupsPage() {
  const [params, setParams] = useSearchParams();
  const view = VIEWS.find((v) => v.state === params.get("state")) ?? VIEWS[0];
  const query = useQuery({ queryKey: ["followups", view.state], queryFn: () => listFollowups(view.state) });
  const data = query.data;

  return (
    <section>
      <h1>Follow-ups</h1>
      <div className={styles.views} role="group" aria-label="Show">
        {VIEWS.map((v) => (
          <button
            key={v.state}
            type="button"
            aria-pressed={v.state === view.state}
            className={v.state === view.state ? styles.on : undefined}
            onClick={() => setParams(v.state === "due" ? {} : { state: v.state }, { replace: true })}
          >
            {v.label}
          </button>
        ))}
      </div>

      <p className={`${styles.count} muted`} aria-live="polite">
        {data && `${data.total} ${data.total === 1 ? "follow-up" : "follow-ups"}`}
      </p>

      {query.isPending && <div role="status" aria-label="Loading follow-ups" className={styles.skeleton} />}
      {query.isError && (
        <div role="alert" className={styles.problem}>
          <p>Couldn&apos;t load the follow-ups. {query.error.message} Nothing was changed.</p>
          <button type="button" onClick={() => void query.refetch()}>
            Retry
          </button>
        </div>
      )}
      {data && data.items.length === 0 && (
        <EmptyState title={view.empty} icon="followups">
          {view.hint}
        </EmptyState>
      )}
      {data && data.items.length > 0 && (
        <ul className={styles.list}>
          {data.items.map((f) => (
            <FollowupCard key={f.id} item={f} today={data.today} showApplication />
          ))}
        </ul>
      )}
    </section>
  );
}
