import { useQuery } from "@tanstack/react-query";
import { useId, useState } from "react";
import { patchDraft, type Draft } from "../api/ai";
import { getContact } from "../api/contacts";
import type { ContactDetail, FollowupItem } from "../api/types";
import { gmailUrl, joinEmail, linkedinProfile, splitEmail, whatsappUrl } from "../lib/draftLinks";
import { AiRequestDialog, CheckNote, PLACEHOLDER } from "./AiRequestDialog";
import { Dialog } from "./Dialog";
import styles from "./DraftFlow.module.css";

type Channel = "email" | "linkedin" | "whatsapp";

const CHOICES: Array<{ value: Channel; label: string; hint: string }> = [
  { value: "email", label: "Email", hint: "A subject and a short body. Opens in Gmail to send." },
  { value: "linkedin", label: "LinkedIn message", hint: "Up to 600 characters. You paste it on LinkedIn." },
  { value: "whatsapp", label: "WhatsApp message", hint: "Up to 500 characters. Opens the chat to send." },
];
/** A hidden-detail token the reply used but this app could not put back (for example a name it never knew). */
const LEFTOVER = /<(?:CONTACT|SENDER|EMAIL|URL|PHONE|DETAIL)_\d+(?:_[A-Z]+)?>/;
const NAME: Record<Channel, string> = { email: "an email", linkedin: "a LinkedIn message", whatsapp: "a WhatsApp message" };

/**
 * FR-23..25: write a follow-up for one channel. Pick the channel, preview and approve what would be sent to the
 * AI, paste back the reply, and then Copy it or open the other site with it filled in. This app sends nothing.
 */
export function DraftFlow({ item, onClose }: { item: FollowupItem; onClose: () => void }) {
  const [channel, setChannel] = useState<Channel | null>(null);
  if (channel === null) return <ChannelChoice item={item} onChoose={setChannel} onClose={onClose} />;
  return (
    <AiRequestDialog
      title={`Write ${NAME[channel]}`}
      base={{ kind: "followup", followup_id: item.id, channel }}
      result={(draft) => <DraftResult draft={draft} channel={channel} contactId={item.contact_id} onClose={onClose} />}
      onClose={onClose}
    />
  );
}

function ChannelChoice({ item, onChoose, onClose }: { item: FollowupItem; onChoose: (c: Channel) => void; onClose: () => void }) {
  const name = useId();
  const [value, setValue] = useState<Channel>("email");
  return (
    <Dialog title="Write a follow-up" onClose={onClose}>
      <fieldset className={styles.channels}>
        <legend>
          Which channel for {item.contact_name ?? "the application"}? Choose one.
        </legend>
        {CHOICES.map((c) => (
          <label key={c.value} className={styles.choice}>
            <input type="radio" name={name} value={c.value} checked={value === c.value} onChange={() => setValue(c.value)} />
            <span>
              {c.label}
              <span className={`${styles.hint} muted`}>{c.hint}</span>
            </span>
          </label>
        ))}
      </fieldset>
      <p className="muted">Next you see exactly what would be sent to the AI before anything is copied.</p>
      <div className={styles.actions}>
        <button type="button" onClick={onClose}>
          Cancel
        </button>
        <button type="button" className="btn-primary" onClick={() => onChoose(value)}>
          Continue
        </button>
      </div>
    </Dialog>
  );
}

function DraftResult({ draft, channel, contactId, onClose }: { draft: Draft; channel: Channel; contactId: string | null; onClose: () => void }) {
  const id = useId();
  const contact = useQuery({ queryKey: ["contacts", contactId], queryFn: () => getContact(contactId as string), enabled: contactId !== null });
  const parts = splitEmail(draft.text);
  const [subject, setSubject] = useState(parts.subject);
  const [body, setBody] = useState(channel === "email" ? parts.body : draft.text);
  const [said, setSaid] = useState("");
  const text = channel === "email" ? joinEmail(subject, body) : body;
  const unfilled = PLACEHOLDER.test(text);
  const leftover = LEFTOVER.exec(text)?.[0] ?? null;
  const ready = !unfilled && leftover === null && body.trim() !== "" && (channel !== "email" || subject.trim() !== "");
  const person: ContactDetail | undefined = contact.data;

  // Keep the owner's edits with the draft. A failure here never blocks copying or opening.
  const keep = () => void patchDraft(draft.id, text).catch(() => undefined);
  const copy = async (what: string, value: string) => {
    keep();
    try {
      await navigator.clipboard.writeText(value);
      setSaid(`${what} copied.`);
    } catch {
      setSaid(`Couldn't copy the ${what.toLowerCase()}. Select it and copy it yourself.`);
    }
  };

  const gmail = channel === "email" ? gmailUrl(person?.email, subject, body) : null;
  const wa = channel === "whatsapp" ? whatsappUrl(person?.phone_e164, body) : null;
  const profile = channel === "linkedin" ? linkedinProfile(person?.linkedin_url) : null;
  const loading = contactId !== null && contact.isPending;

  return (
    <div>
      <CheckNote check={draft.check} />
      {unfilled && (
        <p role="alert" className={styles.problem}>
          Fill in or remove the [[fill: …]] placeholders before you copy or open this.
        </p>
      )}
      {leftover && (
        <p role="alert" className={styles.problem}>
          The text still has {leftover}, a hidden detail this app could not put back. Replace it with the real name or detail before you copy or open this.
        </p>
      )}
      {channel === "email" && (
        <div className={styles.field}>
          <label htmlFor={`${id}-subject`}>Subject</label>
          <input id={`${id}-subject`} value={subject} onChange={(e) => setSubject(e.target.value)} />
        </div>
      )}
      <div className={styles.field}>
        <label htmlFor={`${id}-body`}>{channel === "email" ? "Body" : "Message"} (you can edit it)</label>
        <textarea id={`${id}-body`} rows={channel === "email" ? 10 : 6} value={body} onChange={(e) => setBody(e.target.value)} />
        <span className={`${styles.hint} muted`}>{count(channel, body)}</span>
      </div>

      <div className={styles.row}>
        {channel === "email" ? (
          <>
            <button type="button" disabled={!ready} onClick={() => void copy("Subject", subject)}>
              Copy subject
            </button>
            <button type="button" disabled={!ready} onClick={() => void copy("Body", body)}>
              Copy body
            </button>
            <Open href={ready ? gmail : null} label="Open in Gmail" onOpen={keep} />
          </>
        ) : (
          <>
            <button type="button" disabled={!ready} onClick={() => void copy("Message", body)}>
              Copy message
            </button>
            {channel === "linkedin" ? (
              <Open href={profile} label="Open profile" onOpen={keep} />
            ) : (
              <Open href={ready ? wa : null} label="Open chat" onOpen={keep} />
            )}
          </>
        )}
      </div>
      <p role="status" className="muted">
        {said}
      </p>
      {ready && !loading && channel === "email" && gmail === null && <p className={styles.note}>This is too long for a Gmail link. Copy the subject and body instead.</p>}
      {!loading && channel === "linkedin" && profile === null && <p className={styles.note}>No LinkedIn profile is saved for this contact, so there is nothing to open. Copy the message and find them on LinkedIn.</p>}
      {!loading && channel === "whatsapp" && ready && wa === null && <p className={styles.note}>{person?.phone_e164 ? "This is too long for a WhatsApp link. Copy the message instead." : "No phone number is saved for this contact, so the chat can't be opened. Copy the message instead."}</p>}
      <p className="muted">This app sends nothing. When you have sent it, mark the follow-up as done.</p>
      <div className={styles.actions}>
        <button type="button" onClick={onClose}>
          Close
        </button>
      </div>
    </div>
  );
}

function count(channel: Channel, body: string): string {
  if (channel === "email") return `${body.trim() === "" ? 0 : body.trim().split(/\s+/).length} words. Aim for 180 or fewer.`;
  const limit = channel === "linkedin" ? 600 : 500;
  return `${body.length} of ${limit} characters.`;
}

/** An address that opens in a new tab, or a disabled button when there is nothing to open. */
function Open({ href, label, onOpen }: { href: string | null; label: string; onOpen: () => void }) {
  if (href === null) {
    return (
      <button type="button" disabled>
        {label}
      </button>
    );
  }
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={styles.link} onClick={onOpen}>
      {label} (opens in a new tab)
    </a>
  );
}
