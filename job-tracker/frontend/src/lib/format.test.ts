import { describe, expect, it } from "vitest";
import { companyLabel, daysFrom, formatAgo, formatDate, formatDateTime, formatRelative, isUnknownCompany, todayInIndia } from "./format";
import { statusTone } from "./statuses";

describe("formatDate", () => {
  it("writes 15 Dec 2026", () => {
    expect(formatDate("2026-12-15")).toBe("15 Dec 2026");
    expect(formatDate("2026-01-05")).toBe("5 Jan 2026");
  });
  it("shows nothing for a missing or unreadable date", () => {
    expect(formatDate(null)).toBe("");
    expect(formatDate(undefined)).toBe("");
    expect(formatDate("soon")).toBe("");
  });
  it("does not shift a date by the browser's time zone", () => {
    expect(formatDate("2026-12-31")).toBe("31 Dec 2026");
  });
});

describe("relative dates", () => {
  const today = "2026-12-15";
  it("counts whole days", () => {
    expect(daysFrom("2026-12-17", today)).toBe(2);
    expect(daysFrom("2026-12-10", today)).toBe(-5);
    expect(daysFrom("2027-01-01", "2026-12-31")).toBe(1);
    expect(daysFrom("nope", today)).toBeNull();
  });
  it("words them", () => {
    expect(formatRelative("2026-12-15", today)).toBe("today");
    expect(formatRelative("2026-12-16", today)).toBe("tomorrow");
    expect(formatRelative("2026-12-14", today)).toBe("yesterday");
    expect(formatRelative("2026-12-17", today)).toBe("in 2 days");
    expect(formatRelative("2026-12-10", today)).toBe("5 days ago");
    expect(formatRelative("nope", today)).toBe("");
  });
  it("takes today in India, not UTC", () => {
    // 20:00 UTC on 14 Dec is already 15 Dec 01:30 in Asia/Kolkata.
    expect(todayInIndia(new Date("2026-12-14T20:00:00Z"))).toBe("2026-12-15");
    expect(todayInIndia(new Date("2026-12-14T18:00:00Z"))).toBe("2026-12-14");
  });
});

describe("formatAgo", () => {
  const now = new Date("2026-12-15T12:00:00Z");
  it("uses minutes, hours then days", () => {
    expect(formatAgo("2026-12-15T11:59:40Z", now)).toBe("just now");
    expect(formatAgo("2026-12-15T11:55:00Z", now)).toBe("5 min ago");
    expect(formatAgo("2026-12-15T09:00:00Z", now)).toBe("3 h ago");
    expect(formatAgo("2026-12-12T12:00:00Z", now)).toBe("3 days ago");
  });
  it("never goes negative", () => {
    expect(formatAgo("2026-12-15T12:05:00Z", now)).toBe("just now");
  });
});

describe("formatDateTime", () => {
  it("shows a UTC time in India with am or pm", () => {
    expect(formatDateTime("2026-12-01T09:00:00Z")).toBe("1 Dec 2026, 2:30 pm");
  });

  it("treats a time with no zone as UTC, because that is what the backend means", () => {
    expect(formatDateTime("2026-12-01T09:00:00")).toBe("1 Dec 2026, 2:30 pm");
    expect(formatDateTime("2026-12-01T09:00:00+00:00")).toBe("1 Dec 2026, 2:30 pm");
  });

  it("moves to the next day when India is already there", () => {
    expect(formatDateTime("2026-12-01T20:00:00Z")).toBe("2 Dec 2026, 1:30 am");
  });

  it("is empty for nothing or nonsense", () => {
    expect(formatDateTime(null)).toBe("");
    expect(formatDateTime("not a date")).toBe("");
  });
});

describe("companyLabel", () => {
  it("turns the sync placeholder into readable text, keeping the source", () => {
    expect(companyLabel("(Company not in email – Indeed)")).toBe("Company unknown (Indeed)");
    expect(companyLabel("(Company not in email - SmartRecruiters)")).toBe("Company unknown (SmartRecruiters)");
    expect(isUnknownCompany("(Company not in email – Indeed)")).toBe(true);
  });

  it("leaves real names alone and covers an empty one", () => {
    expect(companyLabel("FreJun")).toBe("FreJun");
    expect(isUnknownCompany("FreJun")).toBe(false);
    expect(companyLabel("  ")).toBe("Company unknown");
    expect(companyLabel(null)).toBe("Company unknown");
  });
});

describe("statusTone", () => {
  it("groups the statuses by stage", () => {
    expect(statusTone("Applied")).toBe("blue");
    expect(statusTone("Technical Interview")).toBe("violet");
    expect(statusTone("Offer")).toBe("green");
    expect(statusTone("Rejected")).toBe("red");
    expect(statusTone("Ghosted")).toBe("grey");
    expect(statusTone(null)).toBe("grey");
  });
});
