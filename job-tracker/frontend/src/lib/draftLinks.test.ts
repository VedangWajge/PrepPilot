import { describe, expect, it } from "vitest";
import { gmailUrl, joinEmail, linkedinProfile, splitEmail, whatsappUrl } from "./draftLinks";

describe("splitEmail and joinEmail", () => {
  it("separates the subject line from the body", () => {
    expect(splitEmail("Subject: Following up\n\nHi Asha,\n\nThanks.")).toEqual({ subject: "Following up", body: "Hi Asha,\n\nThanks." });
    expect(splitEmail("subject:Hello\r\n\r\nBody")).toEqual({ subject: "Hello", body: "Body" });
  });
  it("treats text without a subject line as all body", () => {
    expect(splitEmail("Hi Asha,\nThanks.")).toEqual({ subject: "", body: "Hi Asha,\nThanks." });
  });
  it("puts them back together", () => {
    expect(splitEmail(joinEmail("Hi", "Body text"))).toEqual({ subject: "Hi", body: "Body text" });
  });
});

describe("gmailUrl", () => {
  it("fills the recipient, subject and body, with spaces as %20", () => {
    const url = new URL(gmailUrl("asha@acme.example", "Hello there", "Line 1\nLine 2 & more")!);
    expect(url.origin + url.pathname).toBe("https://mail.google.com/mail/");
    expect(url.searchParams.get("view")).toBe("cm");
    expect(url.searchParams.get("to")).toBe("asha@acme.example");
    expect(url.searchParams.get("su")).toBe("Hello there");
    expect(url.searchParams.get("body")).toBe("Line 1\nLine 2 & more");
    expect(url.href).not.toContain("+");
  });
  it("leaves the recipient out when there is none", () => {
    expect(new URL(gmailUrl(null, "s", "b")!).searchParams.has("to")).toBe(false);
  });
  it("gives nothing when the address would pass 2,000 characters", () => {
    expect(gmailUrl("a@b.example", "s", "x".repeat(2000))).toBeNull();
    expect(gmailUrl("a@b.example", "s", "x".repeat(1500))).not.toBeNull();
  });
});

describe("whatsappUrl", () => {
  it("uses only the digits of the number and encodes the text", () => {
    expect(whatsappUrl("+15550100123", "Hi there & thanks")).toBe("https://wa.me/15550100123?text=Hi%20there%20%26%20thanks");
  });
  it("gives nothing without a number, with a stub, or when too long", () => {
    expect(whatsappUrl(null, "Hi")).toBeNull();
    expect(whatsappUrl("", "Hi")).toBeNull();
    expect(whatsappUrl("+12", "Hi")).toBeNull();
    expect(whatsappUrl("+15550100123", "x".repeat(2000))).toBeNull();
  });
});

describe("linkedinProfile", () => {
  it("accepts an https LinkedIn address", () => {
    expect(linkedinProfile("https://www.linkedin.com/in/asha-rao")).toBe("https://www.linkedin.com/in/asha-rao");
    expect(linkedinProfile("https://linkedin.com/in/x")).toBe("https://linkedin.com/in/x");
  });
  it("refuses other sites, other schemes and junk", () => {
    for (const bad of ["http://www.linkedin.com/in/x", "https://evil.example/linkedin.com", "https://notlinkedin.com/in/x", "javascript:alert(1)", "linkedin.com/in/x", "", null, undefined]) {
      expect(linkedinProfile(bad)).toBeNull();
    }
  });
});
