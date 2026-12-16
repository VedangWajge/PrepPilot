import { useSearchParams } from "react-router-dom";
import { ApplicationPanel } from "../applications/panel/ApplicationPanel";
import styles from "./Dashboard.module.css";
import { ReviewList } from "./ReviewList";

/** The dashboard so far: the Needs Review list. The tiles and the other lists arrive in later steps. */
export function Dashboard() {
  const [params, setParams] = useSearchParams();
  const openId = params.get("app");

  const setOpenId = (id: string | null) => {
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
      <h1>Dashboard</h1>
      <div className={styles.body}>
        <ReviewList onOpen={setOpenId} />
      </div>
      {openId && <ApplicationPanel key={openId} id={openId} onClose={close} />}
    </section>
  );
}
