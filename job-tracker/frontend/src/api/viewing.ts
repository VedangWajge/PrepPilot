/** Whose tracker is on screen when someone has shared theirs. Null means your own.
 * Kept for the tab only (sessionStorage), so closing the tab goes back to your own tracker. */

const KEY = "preppilot-viewing";
export const VIEW_AS_HEADER = "X-PrepPilot-View-As";

let current: string | null | undefined;

export function getViewingAs(): string | null {
  if (current === undefined) {
    try {
      current = sessionStorage.getItem(KEY);
    } catch {
      current = null;
    }
  }
  return current;
}

export function setViewingAs(id: string | null): void {
  current = id;
  try {
    if (id) sessionStorage.setItem(KEY, id);
    else sessionStorage.removeItem(KEY);
  } catch {
    // No storage here: it still works until the page is reloaded.
  }
}
