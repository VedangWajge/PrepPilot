import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import { getPeople, invite, removeInvite, turnOff, turnOn } from "../../api/people";
import { StatusChip } from "../../components/StatusChip";
import styles from "./People.module.css";

function when(iso: string | null): string {
  if (!iso) return "never";
  return new Date(iso).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium" });
}

/** The owner's list of who may use this site: invite an email, see who has joined, turn someone off. */
export function People() {
  const id = useId();
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: ["people"], queryFn: getPeople });
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["people"] });
  const fail = (err: unknown) => setError(err instanceof Error ? err.message : String(err));

  const add = useMutation({
    mutationFn: () => invite(email.trim()),
    onSuccess: async () => {
      setEmail("");
      setError(null);
      await refresh();
    },
    onError: fail,
  });
  const change = useMutation({
    mutationFn: (job: () => Promise<unknown>) => job(),
    onSuccess: async () => {
      setError(null);
      await refresh();
    },
    onError: fail,
  });

  if (query.isError) return <p role="alert">Couldn&apos;t load people. {query.error.message}</p>;
  if (!query.data) return <p className="muted">Loading people…</p>;
  const { people, invites, invite_only: inviteOnly } = query.data;

  return (
    <div className={styles.people}>
      <p className="muted">
        {inviteOnly
          ? "This site is invite-only. Only the Google accounts below can sign in."
          : "Anyone with a Google account can join. Turn on invite-only to limit it."}
      </p>

      <form
        className={styles.invite}
        onSubmit={(e) => {
          e.preventDefault();
          add.mutate();
        }}
      >
        <label htmlFor={id}>Invite by Google email</label>
        <div className={styles.inline}>
          <input id={id} type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@gmail.com" />
          <button type="submit" disabled={add.isPending || email.trim() === ""}>
            Invite
          </button>
        </div>
      </form>
      {error && <p role="alert">{error}</p>}

      {invites.length > 0 && (
        <>
          <h3>Waiting to join</h3>
          <ul className={styles.list}>
            {invites.map((i) => (
              <li key={i.id}>
                <span>{i.email}</span>
                <span className="muted">invited {when(i.invited_at)}</span>
                <button type="button" onClick={() => change.mutate(() => removeInvite(i.id))}>
                  Withdraw
                </button>
              </li>
            ))}
          </ul>
        </>
      )}

      <h3>People</h3>
      <ul className={styles.list}>
        {people.map((p) => (
          <li key={p.id}>
            <span>
              {p.name}
              {p.email && <span className="muted"> {p.email}</span>}
            </span>
            <span>
              {p.is_admin ? <StatusChip kind="good" label="Owner" /> : p.disabled ? <StatusChip kind="critical" label="Turned off" /> : <span className="muted">last in {when(p.last_login_at)}</span>}
            </span>
            {!p.is_admin && (
              <button type="button" onClick={() => change.mutate(() => (p.disabled ? turnOn(p.id) : turnOff(p.id)))}>
                {p.disabled ? "Turn on" : "Turn off"}
              </button>
            )}
          </li>
        ))}
      </ul>
      <p className="muted">
        {people.length} of {query.data.limit} places used.
      </p>
    </div>
  );
}
