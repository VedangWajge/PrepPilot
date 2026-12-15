import { describe, expect, it } from "vitest";
import { safeHref } from "./safeUrl";

describe("safeHref", () => {
  it.each([
    ["https://example.com/jobs/1?x=1", "https://example.com/jobs/1?x=1"],
    ["http://example.com/", "http://example.com/"],
    ["mailto:pat@example.com", "mailto:pat@example.com"],
    ["https://wa.me/15550100", "https://wa.me/15550100"],
    ["  https://example.com  ", "https://example.com/"],
  ])("allows %s", (raw, expected) => {
    expect(safeHref(raw)).toBe(expected);
  });

  it.each([
    "javascript:alert(1)",
    "JaVaScRiPt:alert(1)",
    "java\nscript:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "file:///C:/Windows/win.ini",
    "vbscript:msgbox(1)",
    "//evil.example/x",
    "example.com/no-scheme",
    "",
  ])("refuses %j", (raw) => {
    expect(safeHref(raw)).toBeNull();
  });

  it("refuses null and undefined", () => {
    expect(safeHref(null)).toBeNull();
    expect(safeHref(undefined)).toBeNull();
  });
});
