import { useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import { api } from "../../api/client";
import styles from "./GettingStarted.module.css";

/** Where the person pastes the link of their own tracker Sheet. */
export function SheetLink({ current }: { current?: boolean }) {
  const id = useId();
  const queryClient = useQueryClient();
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  return (
    <form
      className={styles.inline}
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        setSaved(false);
        api("/api/settings", { method: "PUT", body: { sheet_id: value.trim() } })
          .then(async () => {
            setValue("");
            setSaved(true);
            await queryClient.invalidateQueries({ queryKey: ["system-status"] });
          })
          .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)));
      }}
    >
      <label htmlFor={id} className="sr-only">
        Link of your tracker sheet
      </label>
      <input id={id} value={value} onChange={(e) => { setValue(e.target.value); setSaved(false); }} placeholder={current ? "Paste a new link to replace it" : "https://docs.google.com/spreadsheets/d/…"} />
      <button type="submit" disabled={value.trim() === ""}>
        Save link
      </button>
      <span role="status" className="muted">
        {saved ? "Saved." : ""}
      </span>
      {error && <span role="alert">{error}</span>}
    </form>
  );
}
