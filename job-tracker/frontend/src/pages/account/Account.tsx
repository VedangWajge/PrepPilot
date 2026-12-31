import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import { downloadExport, getMe, leave, renameMe } from "../../api/account";
import styles from "../people/People.module.css";

/** Your name, a copy of your data, and leaving. */
export function Account() {
  const nameId = useId();
  const confirmId = useId();
  const queryClient = useQueryClient();
  const me = useQuery({ queryKey: ["me"], queryFn: getMe });
  const [draft, setDraft] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [confirm, setConfirm] = useState("");
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fail = (err: unknown) => setError(err instanceof Error ? err.message : String(err));

  if (me.isError) return <p role="alert">Couldn&apos;t load your account. {me.error.message}</p>;
  if (!me.data) return <p className="muted">Loading…</p>;
  const name = draft ?? me.data.name;

  return (
    <div className={styles.people}>
      <form
        className={styles.invite}
        onSubmit={(e) => {
          e.preventDefault();
          setError(null);
          renameMe(name)
            .then(async () => {
              setDraft(null);
              setSaved(true);
              await queryClient.invalidateQueries({ queryKey: ["me"] });
              await queryClient.invalidateQueries({ queryKey: ["system-status"] });
            })
            .catch(fail);
        }}
      >
        <label htmlFor={nameId}>Your name</label>
        <div className={styles.inline}>
          <input id={nameId} value={name} maxLength={60} onChange={(e) => { setDraft(e.target.value); setSaved(false); }} />
          <button type="submit" disabled={draft === null || draft.trim() === ""}>
            Save
          </button>
          <span role="status" className="muted">
            {saved ? "Saved." : ""}
          </span>
        </div>
        {me.data.email && <span className="muted">Signed in as {me.data.email}</span>}
      </form>

      <div>
        <button type="button" onClick={() => downloadExport().catch(fail)}>
          Download my data
        </button>
        <span className="muted"> A JSON file with everything you have saved here.</span>
      </div>

      {!me.data.is_admin && (
        <div>
          {!open ? (
            <button type="button" onClick={() => setOpen(true)}>
              Delete my account…
            </button>
          ) : (
            <form
              className={styles.invite}
              onSubmit={(e) => {
                e.preventDefault();
                setError(null);
                leave(confirm)
                  .then(() => window.location.assign("/"))
                  .catch(fail);
              }}
            >
              <label htmlFor={confirmId}>
                This removes your account, every application and contact, and your Google connection. It cannot be undone. Type <strong>delete</strong> to confirm.
              </label>
              <div className={styles.inline}>
                <input id={confirmId} value={confirm} autoComplete="off" onChange={(e) => setConfirm(e.target.value)} />
                <button type="submit" disabled={confirm.trim().toLowerCase() !== "delete"}>
                  Delete everything
                </button>
                <button type="button" onClick={() => { setOpen(false); setConfirm(""); }}>
                  Cancel
                </button>
              </div>
            </form>
          )}
        </div>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
