import { useEffect, useId, useRef, type KeyboardEvent, type ReactNode } from "react";
import styles from "./Dialog.module.css";

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

interface Props {
  title: string;
  onClose: () => void;
  children: ReactNode;
  /** "alertdialog" for a question that needs an answer. */
  role?: "dialog" | "alertdialog";
  /** Which control gets focus first. Default: the dialog's first control. */
  initialFocus?: string;
  /** A wider box, for a dialog that shows a lot of text. */
  wide?: boolean;
}

/** A small centred modal: focus stays inside, Esc and the backdrop close it, focus returns afterwards. */
export function Dialog({ title, onClose, children, role = "dialog", initialFocus, wide }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const titleId = useId();

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const target = initialFocus ? box.current?.querySelector<HTMLElement>(initialFocus) : null;
    (target ?? box.current?.querySelector<HTMLElement>(FOCUSABLE) ?? box.current)?.focus();
    return () => {
      // After the dialog has left the screen, so a row that re-rendered still gets its focus back.
      setTimeout(() => {
        if (opener?.isConnected) opener.focus();
      }, 0);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      onClose();
      return;
    }
    if (e.key !== "Tab" || !box.current) return;
    const items = [...box.current.querySelectorAll<HTMLElement>(FOCUSABLE)];
    if (items.length === 0) return;
    const first = items[0];
    const last = items[items.length - 1];
    const active = document.activeElement;
    if (e.shiftKey && (active === first || active === box.current)) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && active === last) {
      e.preventDefault();
      first.focus();
    }
  };

  return (
    <>
      <div className={styles.backdrop} onClick={onClose} aria-hidden="true" />
      <div
        ref={box}
        role={role}
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={wide ? `${styles.box} ${styles.wide}` : styles.box}
        onKeyDown={onKeyDown}
      >
        <h2 id={titleId} className={styles.title}>
          {title}
        </h2>
        {children}
      </div>
    </>
  );
}
