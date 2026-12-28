import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { backend, named, open } from "./helpers";

// A follow-up written for one channel, with a made-up reply standing in for Claude's. The app never sends
// anything: it opens Gmail or WhatsApp with the text filled in, and the owner presses send there.

async function violations(page: Page) {
  const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  return result.violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map((v) => `${v.id} (${v.impact}): ${v.help}\n  ${v.nodes.map((n) => n.target.join(" ")).slice(0, 5).join("\n  ")}`);
}

async function setUpFollowup(request: Parameters<typeof backend>[0]) {
  const { call } = await backend(request);
  const company = named("Draft Co");
  const app = await call<{ id: string }>("POST", "/api/applications", { company, role: "SDE", status: "Applied" });
  // Each test has its own details, because contacts with the same email, phone or profile are refused as duplicates.
  const tag = Math.random().toString(36).slice(2, 8);
  const phone = `+1555${String(Math.floor(Math.random() * 9_000_000) + 1_000_000)}`;
  const profile = `https://www.linkedin.com/in/asha-rao-${tag}`;
  const person = await call<{ id: string }>("POST", "/api/contacts", { name: "Asha Rao", email: `asha-${tag}@example.test`, phone_e164: phone, linkedin_url: profile });
  await call("POST", `/api/applications/${app.id}/contacts/${person.id}`, {});
  await call("POST", `/api/applications/${app.id}/followups`, { due_on: "2020-01-01", contact_id: person.id });
  return { company, phone, profile };
}

async function writeVia(page: Page, company: string, channel: RegExp, reply: string) {
  await open(page, "/followups");
  const card = page.getByRole("link", { name: company }).locator("xpath=ancestor::li");
  await card.getByRole("button", { name: "Write a message" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("radio", { name: channel }).check();
  expect(await violations(page)).toEqual([]);
  await dialog.getByRole("button", { name: "Continue" }).click();
  await expect(dialog.getByLabel(/The exact text that will be copied for/)).toContainText("Write");
  await dialog.getByRole("button", { name: /^Approve and continue/ }).click();
  await dialog.getByLabel("Paste Claude's reply here").fill(reply);
  await dialog.getByRole("button", { name: "Use this reply" }).click();
  return dialog;
}

test("an email follow-up opens in Gmail with the text filled in, and nothing is sent by the app", async ({ page, request, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const { company } = await setUpFollowup(request);
  const sent: string[] = [];
  page.on("request", (r) => {
    if (r.method() !== "GET") sent.push(`${r.method()} ${new URL(r.url()).pathname}`);
  });
  const dialog = await writeVia(page, company, /^Email/, "Subject: Following up on my application\n\nHi <CONTACT_1>,\nI applied last week and wanted to check in.\nRegards");
  await expect(dialog.getByLabel("Subject")).toHaveValue("Following up on my application");
  await expect(dialog.getByLabel(/^Body/)).toHaveValue(/Hi Asha Rao,/);
  expect(await violations(page)).toEqual([]);

  const link = dialog.getByRole("link", { name: /Open in Gmail/ });
  const href = (await link.getAttribute("href"))!;
  expect(new URL(href).origin).toBe("https://mail.google.com");
  expect(new URL(href).searchParams.get("su")).toBe("Following up on my application");
  expect(new URL(href).searchParams.get("body")).toContain("Hi Asha Rao,");
  await expect(link).toHaveAttribute("rel", "noopener noreferrer");

  await dialog.getByRole("button", { name: "Copy subject" }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("Following up on my application");
  // Everything the page did to the backend was a preview, an approval, a reply or a saved edit: never a send.
  expect(sent.every((s) => /\/api\/ai\//.test(s))).toBe(true);
});

test("a WhatsApp follow-up opens the chat with the number and text filled in", async ({ page, request }) => {
  const { company, phone } = await setUpFollowup(request);
  const dialog = await writeVia(page, company, /^WhatsApp/, "Hi <CONTACT_1>, just checking in on my application.");
  const href = (await dialog.getByRole("link", { name: /Open chat/ }).getAttribute("href"))!;
  expect(href).toBe(`https://wa.me/${phone.slice(1)}?text=Hi%20Asha%20Rao%2C%20just%20checking%20in%20on%20my%20application.`);
  expect(await violations(page)).toEqual([]);
});

test("a LinkedIn follow-up offers Copy and the contact's profile", async ({ page, request }) => {
  const { company, profile } = await setUpFollowup(request);
  const dialog = await writeVia(page, company, /^LinkedIn/, "Hi <CONTACT_1>, following up.");
  await expect(dialog.getByRole("link", { name: /Open profile/ })).toHaveAttribute("href", profile);
  await expect(dialog.getByRole("button", { name: "Copy message" })).toBeEnabled();
});
