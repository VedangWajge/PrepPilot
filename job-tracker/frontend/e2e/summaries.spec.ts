import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { backend, named, open } from "./helpers";

// A summary of a logged entry, start to finish, with a made-up reply standing in for Claude's. The app
// never talks to Claude: the owner copies the prompt, pastes it there, and pastes the reply back.

async function violations(page: Page) {
  const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  return result.violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map((v) => `${v.id} (${v.impact}): ${v.help}\n  ${v.nodes.map((n) => n.target.join(" ")).slice(0, 5).join("\n  ")}`);
}

test("a reply from Claude becomes a pending summary, and only an approved one is used", async ({ page, request, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const { call, get } = await backend(request);
  const app = await call<{ id: string }>("POST", "/api/applications", { company: named("Summary Co"), role: "SDE", status: "Applied" });
  const person = await call<{ id: string }>("POST", "/api/contacts", { name: "Asha Rao", email: `asha-${Date.now()}@example.test` });
  await call("POST", `/api/applications/${app.id}/contacts/${person.id}`, {});
  const original = "  Hi, we can talk on Monday.\nThe team is hiring.  ";
  const entry = await call<{ id: string }>("POST", "/api/communications", {
    application_id: app.id, contact_id: person.id, channel: "email", direction: "inbound",
    occurred_at: new Date(Date.now() - 3_600_000).toISOString(), original_text: original,
  });

  await open(page, `/applications/${app.id}?tab=contacts`);
  await page.getByRole("button", { name: /^Summarise/ }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel(/The exact text that will be copied for/)).toContainText("Hi, we can talk on Monday");
  // The person's name is hidden in what would leave this computer.
  await expect(dialog.getByLabel(/The exact text that will be copied for/)).not.toContainText("Asha Rao");
  expect(await violations(page)).toEqual([]);
  await dialog.getByRole("button", { name: /^Approve and continue/ }).click();

  await dialog.getByRole("button", { name: "Copy prompt for Claude" }).click();
  await expect(dialog.getByText(/Copied\./)).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain("Hi, we can talk on Monday");
  expect(await violations(page)).toEqual([]);

  await dialog.getByLabel("Paste Claude's reply here").fill("Who: <CONTACT_1>\nWhat was said: a call on Monday.\nNext step: reply to confirm.");
  await dialog.getByRole("button", { name: "Use this reply" }).click();
  await expect(dialog.getByLabel("Reply (you can edit it)")).toHaveValue(/Who: Asha Rao/);
  expect(await violations(page)).toEqual([]);
  await dialog.getByRole("button", { name: "Save as a pending summary" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);

  await expect(page.getByText("AI-generated · pending approval")).toBeVisible();
  await expect(page.getByText(/It is not used until you approve it/)).toBeVisible();
  const read = async () => (await get<{ items: Array<{ original_text: string; summaries: Array<{ state: string }> }> }>(`/api/communications?application_id=${app.id}`)).items[0];
  expect((await read()).original_text).toBe(original);
  expect((await read()).summaries.map((s) => s.state)).toEqual(["pending"]);

  await page.getByRole("button", { name: /^Approve the summary/ }).click();
  await expect(page.getByText(/Approved\. It can be used/)).toBeVisible();
  expect((await read()).summaries.map((s) => s.state)).toEqual(["approved"]);
  expect((await read()).original_text).toBe(original);
  expect(entry.id).toBeTruthy();
});
