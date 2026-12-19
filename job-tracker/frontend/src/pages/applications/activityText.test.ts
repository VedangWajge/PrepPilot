import { describe, expect, it } from "vitest";
import type { ActivityEntry } from "../../api/types";
import { describeActivity } from "./activityText";

function entry(type: string, payload: Record<string, unknown> | null = null): ActivityEntry {
  return { id: "x", type, actor: "me", payload, occurred_at: "2026-12-01T09:00:00Z" };
}

describe("describeActivity", () => {
  it("describes a status change with both statuses", () => {
    expect(describeActivity(entry("status_changed", { from: "Applied", to: "Assessment" }))).toBe(
      "Status: Applied → Assessment",
    );
  });

  it("describes an edit field by field, with dates written out and empty values named", () => {
    const text = describeActivity(
      entry("edited", {
        changes: {
          next_followup_on: { from: null, to: "2026-12-20" },
          role: { from: "SDE", to: "SDE II" },
        },
      }),
    );
    expect(text).toContain("Next follow-up: empty → 20 Dec 2026");
    expect(text).toContain("Job title: SDE → SDE II");
  });

  it("says what the Sheet changed or suggested", () => {
    expect(describeActivity(entry("sheet_change_applied", { field: "location", from: "Pune", to: "Remote" }))).toBe(
      "The Sheet changed. Location: Pune → Remote",
    );
    expect(
      describeActivity(entry("sheet_change_suggested", { field: "role", app_value: "SDE", sheet_value: "SDE II" })),
    ).toBe("The Sheet suggested a change. Job title: SDE → SDE II");
  });

  it("names what was accepted and what was kept", () => {
    expect(describeActivity(entry("suggestion_accepted", { field: "salary" }))).toBe("Accepted the Sheet's salary");
    expect(describeActivity(entry("suggestion_dismissed", { field: "salary" }))).toBe("Kept your salary, not the Sheet's");
  });

  it("includes the review reason, and copes with a missing payload", () => {
    expect(describeActivity(entry("review_flagged", { reason: "Possible duplicate" }))).toBe(
      "Marked as needing review: Possible duplicate",
    );
    expect(describeActivity(entry("review_flagged"))).toBe("Marked as needing review");
    expect(describeActivity(entry("edited"))).toBe("Edited");
  });

  it("describes a logged communication by channel and direction, and a correction", () => {
    expect(describeActivity(entry("communication_logged", { channel: "linkedin", direction: "outbound", correction: false }))).toBe("Logged linkedin, sent");
    expect(describeActivity(entry("communication_logged", { channel: "phone", direction: "unknown", correction: true }))).toBe("Logged a correction: phone call");
  });

  it("falls back to a readable form for a kind it doesn't know", () => {
    expect(describeActivity(entry("something_new"))).toBe("something new");
  });

  it("cuts very long values", () => {
    const long = "x".repeat(200);
    const text = describeActivity(entry("edited", { changes: { notes_long: { from: null, to: long } } }));
    expect(text.length).toBeLessThan(150);
    expect(text).toContain("…");
  });
});

describe("describeActivity: follow-ups", () => {
  it("describes scheduling, moving and finishing a follow-up", () => {
    expect(describeActivity(entry("followup_scheduled", { due_on: "2026-12-20" }))).toBe("Follow-up scheduled for 20 Dec 2026");
    expect(describeActivity(entry("followup_rescheduled", { from: "2026-12-20", to: "2026-12-27" }))).toBe(
      "Follow-up moved from 20 Dec 2026 to 27 Dec 2026",
    );
    expect(describeActivity(entry("followup_completed", { channel: "email", next_due_on: "2026-12-27" }))).toBe(
      "Follow-up done by email; next on 27 Dec 2026",
    );
    expect(describeActivity(entry("followup_completed", {}))).toBe("Follow-up done");
  });

  it("says why a follow-up stopped", () => {
    expect(describeActivity(entry("followup_cancelled", {}))).toBe("Follow-up cancelled");
    expect(describeActivity(entry("followup_cancelled", { reason: "contact_unlinked" }))).toBe(
      "Follow-up cancelled because the contact was unlinked",
    );
    expect(describeActivity(entry("followup_paused", {}))).toBe("Follow-up paused: the contact replied");
    expect(describeActivity(entry("followup_resumed", {}))).toBe("Follow-up resumed");
  });

  it("describes an interval change and a return to the default", () => {
    expect(describeActivity(entry("followup_interval_changed", { interval_days: 10 }))).toBe("Follow-up interval set to 10 days");
    expect(describeActivity(entry("followup_interval_changed", { interval_days: null }))).toBe("Follow-up interval back to the default");
  });
});
