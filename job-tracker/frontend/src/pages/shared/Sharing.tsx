import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import { getMyShares, shareWith, stopSharing } from "../../api/sharing";
import styles from "../people/People.module.css";

/** Lets you choose who can look at your tracker. They see the dashboard and applications only. */
export function Sharing() {
  const id = useId();
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: ["sharing"], queryFn: getMyShares });
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["sharing"] });
  const fail = (err: unknown) => setError(err instanceof Error ? err.message : String(err));

  const add = useMutation({
    mutationFn: () => shareWith(email.trim()),
    onSuccess: async () => {
      setEmail("");
      setError(null);
      await refresh();
    },
    onError: fail,
  });
  const remove = useMutation({
    mutationFn: (shareId: string) => stopSharing(shareId),
    onSuccess: async () => {
      setError(null);
      await refresh();
    },
    onError: fail,
  });

  if (query.isError) return <p role="alert">Couldn&apos;t load sharing. {query.error.message}</p>;
  if (!query.data) return <p className="muted">Loading…</p>;
  const { shares, limit } = query.data;

  return (
    <div className={styles.people}>
      <p className="muted">
        People you add can open your dashboard and applications, and only look. They never see your contacts, messages or Google account. You can stop at any time.
      </p>
      <form
        className={styles.invite}
        onSubmit={(e) => {
          e.preventDefault();
          add.mutate();
        }}
      >
        <label htmlFor={id}>Share with a Google email</label>
        <div className={styles.inline}>
          <input id={id} type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="mentor@gmail.com" />
          <button type="submit" disabled={add.isPending || email.trim() === "" || shares.length >= limit}>
            Share
          </button>
        </div>
      </form>
      {error && <p role="alert">{error}</p>}
      {shares.length === 0 ? (
        <p className="muted">You haven&apos;t shared with anyone.</p>
      ) : (
        <ul className={styles.list}>
          {shares.map((s) => (
            <li key={s.id}>
              <span>{s.email}</span>
              <span className="muted">since {new Date(s.shared_at).toLocaleDateString("en-IN", { dateStyle: "medium" })}</span>
              <button type="button" onClick={() => remove.mutate(s.id)}>
                Stop sharing
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
