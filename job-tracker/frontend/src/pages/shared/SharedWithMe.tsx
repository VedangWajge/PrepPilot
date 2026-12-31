import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { getShared } from "../../api/sharing";
import { setViewingAs } from "../../api/viewing";
import { EmptyState } from "../../components/EmptyState";
import styles from "./SharedWithMe.module.css";

/** The trackers other people have shared with you. Opening one shows it, read-only, in the same screens. */
export function SharedWithMe() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: ["shared"], queryFn: getShared });

  function open(id: string) {
    setViewingAs(id);
    queryClient.clear(); // nothing from your own tracker may linger on screen
    navigate("/");
  }

  return (
    <section className={styles.page}>
      <h1>Shared with me</h1>
      {query.isPending && <p className="muted">Loading…</p>}
      {query.isError && <p role="alert">Couldn&apos;t load this. {query.error.message}</p>}
      {query.data && query.data.trackers.length === 0 && (
        <EmptyState title="Nobody has shared a tracker with you yet">
          Ask a friend to open Settings, choose Sharing, and add the Google email you sign in with.
        </EmptyState>
      )}
      {query.data && query.data.trackers.length > 0 && (
        <ul className={styles.list}>
          {query.data.trackers.map((t) => (
            <li key={t.id}>
              <div>
                <strong>{t.name}</strong>
                <span className="muted"> {t.email}</span>
              </div>
              <button type="button" onClick={() => open(t.id)}>
                Open
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
