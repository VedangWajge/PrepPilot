import { ApiError } from "../../../api/client";
import styles from "./panel.module.css";

/** A failed save, in words. Nothing was saved, and the message says so. */
export function Problem({ error }: { error: Error | null }) {
  if (!error) return null;
  const stale = error instanceof ApiError && error.status === 409;
  return (
    <p role="alert" className={styles.problem}>
      {error.message} {stale ? "The latest version has been reloaded." : "Nothing was changed."}
    </p>
  );
}
