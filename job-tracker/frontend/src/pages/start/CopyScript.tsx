import { useState } from "react";
import { readToken, TOKEN_HEADER } from "../../api/client";
import styles from "./GettingStarted.module.css";

async function fetchScript(): Promise<string> {
  // The script is plain text, so it is fetched directly, with the same session token.
  const token = readToken();
  const response = await fetch("/api/onboarding/script", { headers: token ? { [TOKEN_HEADER]: token } : {} });
  if (!response.ok) throw new Error("Couldn't get the script. Reload the page and try again.");
  return response.text();
}

/** Copies the Gmail reader script, for a sheet copy that did not come with it, or to update it. */
export function CopyScript({ label = "Copy the Gmail reader script" }: { label?: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const [error, setError] = useState<string | null>(null);

  return (
    <span className={styles.inline}>
      <button
        type="button"
        onClick={() => {
          setError(null);
          fetchScript()
            .then((text) => navigator.clipboard.writeText(text))
            .then(() => setState("copied"))
            .catch((err: unknown) => {
              setState("failed");
              setError(err instanceof Error ? err.message : "Couldn't copy it. Try again.");
            });
        }}
      >
        {label}
      </button>
      {state === "copied" && (
        <span role="status" className="muted">
          Copied. Paste it into Apps Script, then run setup.
        </span>
      )}
      {error && <span role="alert">{error}</span>}
    </span>
  );
}
