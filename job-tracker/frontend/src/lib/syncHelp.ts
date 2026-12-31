/** Turns the reason a first sync failed into what to do about it, in plain words. Anything it does
 * not recognise is shown as it came, so nothing is hidden. */
export function explainSyncProblem(detail: string): string {
  const text = detail.toLowerCase();
  if (text.includes("should be headed") || text.includes("no header row")) {
    return "This sheet does not have the tracker's columns. Use Make a copy on the template sheet instead of starting a new one.";
  }
  if (text.includes("no application rows")) {
    return "Your sheet has no applications yet. Turn on the Gmail reader (step 4) so it can fill the sheet, or type one row in by hand, then sync again.";
  }
  if (text.includes("not found") || text.includes(" 404")) {
    return "PrepPilot could not find that sheet. Check the link, and that you connected the same Google account that owns the sheet.";
  }
  if (text.includes("permission") || text.includes(" 403")) {
    return "PrepPilot is not allowed to open that sheet. Open it while signed in to the Google account you connected here, or connect that account again.";
  }
  if (text.includes("isn't connected") || text.includes("not connected")) {
    return "Connect your Google account first (step 1).";
  }
  if (text.includes("no sheet has been set")) {
    return "Paste the link of your sheet first (step 3).";
  }
  return detail;
}
