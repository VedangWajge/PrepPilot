import { useQuery } from "@tanstack/react-query";
import { useId, useState } from "react";
import { getFollowupSettings, setApplicationInterval } from "../../../api/followups";
import type { ApplicationDetail } from "../../../api/types";
import { FollowupCard } from "../../../components/FollowupCard";
import { ScheduleDialog, useFollowupSave } from "../../../components/FollowupDialogs";
import { companyLabel, formatDate, todayInIndia } from "../../../lib/format";
import { followupStateLabel, isOpen } from "../../../lib/followups";
import { Problem } from "../panel/Problem";
import styles from "./FollowupSection.module.css";

/** FR-19 to FR-22 on the application page: what is scheduled, what you can do about it, and the history. */
export function FollowupSection({ detail }: { detail: ApplicationDetail }) {
  const headingId = useId();
  const inputId = useId();
  const today = todayInIndia();
  const settings = useQuery({ queryKey: ["followup-settings"], queryFn: getFollowupSettings });
  const fallback = settings.data?.default_interval_days ?? 7;
  const [scheduling, setScheduling] = useState(false);
  const [days, setDays] = useState(detail.followup_interval_days?.toString() ?? "");
  const [seen, setSeen] = useState(detail.followup_interval_days);
  const save = useFollowupSave();

  // A new value from the server is the new starting point for the field.
  if (seen !== detail.followup_interval_days) {
    setSeen(detail.followup_interval_days);
    setDays(detail.followup_interval_days?.toString() ?? "");
  }

  const open = detail.followups.filter(isOpen);
  const history = detail.followups.filter((f) => !isOpen(f));
  const taken = new Set(open.map((f) => f.contact_id));
  const freeContacts = detail.contacts.filter((c) => !taken.has(c.contact_id)).map((c) => ({ id: c.contact_id, name: c.name }));
  const allowApplication = !taken.has(null);
  const canSchedule = allowApplication || freeContacts.length > 0;
  const parsed = days.trim() === "" ? null : Number(days);
  const valid = parsed === null || (Number.isInteger(parsed) && parsed >= 1 && parsed <= 365);
  const dirty = parsed !== (detail.followup_interval_days ?? null);
  const legacy = open.length === 0 && detail.followups.length === 0 ? detail.next_followup_on : null;

  return (
    <section aria-labelledby={headingId} className={styles.section}>
      <div className={styles.head}>
        <h3 id={headingId}>Follow-up</h3>
        {canSchedule && (
          <button type="button" onClick={() => setScheduling(true)}>
            Schedule
          </button>
        )}
      </div>

      {open.length > 0 ? (
        <ul className={styles.list}>
          {open.map((f) => (
            <FollowupCard key={f.id} item={f} today={today} />
          ))}
        </ul>
      ) : (
        <p className="muted">
          {legacy ? `No follow-up scheduled in the app. The Sheet has ${formatDate(legacy)}.` : "No follow-up scheduled."}
        </p>
      )}

      <form
        className={styles.interval}
        onSubmit={(e) => {
          e.preventDefault();
          if (valid && dirty) void save.run(() => setApplicationInterval(detail.id, parsed));
        }}
      >
        <label htmlFor={inputId}>Repeat every (days)</label>
        <div className={styles.intervalRow}>
          <input id={inputId} type="number" inputMode="numeric" min={1} max={365} value={days} placeholder={String(fallback)} onChange={(e) => setDays(e.target.value)} aria-invalid={!valid || undefined} />
          <button type="submit" disabled={!valid || !dirty || save.busy}>
            Save
          </button>
        </div>
        <span className={`${styles.hint} muted`}>Leave blank to use the default of {fallback} days. A contact can have their own on the Contacts tab.</span>
      </form>
      <Problem error={save.error} />

      {history.length > 0 && (
        <details className={styles.history}>
          <summary>History ({history.length})</summary>
          <ul className={styles.historyList}>
            {history.map((f) => (
              <li key={f.id}>
                <span className="num">{formatDate(f.due_on)}</span> · {f.contact_name ?? "The application"} · {followupStateLabel(f)}
                {f.channel_used ? ` by ${f.channel_used.replace("_", " ")}` : ""}
              </li>
            ))}
          </ul>
        </details>
      )}

      {scheduling && (
        <ScheduleDialog
          applicationId={detail.id}
          company={companyLabel(detail.company)}
          contacts={freeContacts}
          allowApplication={allowApplication}
          intervalHint={detail.followup_interval_days ?? fallback}
          onClose={() => setScheduling(false)}
        />
      )}
    </section>
  );
}
