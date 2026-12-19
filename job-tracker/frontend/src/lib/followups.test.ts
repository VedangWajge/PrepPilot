import { describe, expect, it } from "vitest";
import { addDays, followupStateLabel, isOpen } from "./followups";

describe("addDays", () => {
  it("moves a calendar date forward across month and year ends", () => {
    expect(addDays("2026-12-17", 7)).toBe("2026-12-24");
    expect(addDays("2026-12-28", 7)).toBe("2027-01-04");
    expect(addDays("2028-02-25", 5)).toBe("2028-03-01"); // a leap year
    expect(addDays("2026-12-17", 0)).toBe("2026-12-17");
  });
});

describe("followupStateLabel", () => {
  it("says it in words", () => {
    expect(followupStateLabel({ display_state: "overdue", overdue_days: 3 })).toBe("Overdue by 3 days");
    expect(followupStateLabel({ display_state: "overdue", overdue_days: 1 })).toBe("Overdue by 1 day");
    expect(followupStateLabel({ display_state: "due", overdue_days: 0 })).toBe("Due today");
    expect(followupStateLabel({ display_state: "paused_reply_received", overdue_days: 0 })).toBe("Reply received: review");
    expect(followupStateLabel({ display_state: "scheduled", overdue_days: 0 })).toBe("Scheduled");
  });
});

describe("isOpen", () => {
  it("is true for scheduled and paused, false once finished", () => {
    expect(isOpen({ state: "scheduled" })).toBe(true);
    expect(isOpen({ state: "paused_reply_received" })).toBe(true);
    expect(isOpen({ state: "done" })).toBe(false);
    expect(isOpen({ state: "cancelled" })).toBe(false);
  });
});
