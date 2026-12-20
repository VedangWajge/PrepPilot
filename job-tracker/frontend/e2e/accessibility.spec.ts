import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { backend, named, open, setTheme } from "./helpers";

// Serious and critical violations fail the test. Each page is checked in light and dark.
// These run only against the throwaway backend (e2e/server.py): it has no Google connection,
// so Settings never shows a real account.

async function violations(page: Page) {
  const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  return result.violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map((v) => `${v.id} (${v.impact}): ${v.help}\n  ${v.nodes.map((n) => n.target.join(" ")).slice(0, 5).join("\n  ")}`);
}

let applicationId = "";
let contactId = "";

test.beforeAll(async ({ request }) => {
  const { call } = await backend(request);
  const app = await call<{ id: string }>("POST", "/api/applications", { company: named("Axe Co"), role: "Backend Engineer", status: "Applied" });
  applicationId = app.id;
  await call("POST", "/api/applications", { company: named("Ghost Co"), role: "SDE", status: "Ghosted" });
  const person = await call<{ id: string }>("POST", "/api/contacts", { name: "Asha Rao", email: `asha-${Date.now()}@example.test` });
  contactId = person.id;
  await call("POST", `/api/applications/${app.id}/contacts/${person.id}`, {});
  await call("POST", `/api/applications/${app.id}/followups`, { due_on: "2020-01-01", contact_id: person.id });
  await call("POST", "/api/communications", {
    application_id: app.id, contact_id: person.id, channel: "email", direction: "outbound",
    occurred_at: new Date(Date.now() - 86_400_000).toISOString(), original_text: "Hello, checking in.",
  });
});

const pages: Array<[string, () => string]> = [
  ["Dashboard", () => "/"],
  ["Applications table", () => "/applications"],
  ["Applications Kanban", () => "/applications?view=kanban"],
  ["Application page, Overview", () => `/applications/${applicationId}`],
  ["Application page, Contacts", () => `/applications/${applicationId}?tab=contacts`],
  ["Application side panel", () => `/applications?app=${applicationId}`],
  ["Contacts", () => "/contacts"],
  ["A contact", () => `/contacts/${contactId}`],
  ["Follow-ups, due", () => "/followups"],
  ["Follow-ups, upcoming", () => "/followups?state=upcoming"],
  ["Follow-ups, history", () => "/followups?state=history"],
  ["Settings", () => "/settings"],
];

for (const theme of ["light", "dark"] as const) {
  for (const [name, route] of pages) {
    test(`${name} has no serious accessibility problems (${theme})`, async ({ page }) => {
      await setTheme(page, theme);
      await open(page, route());
      await page.waitForLoadState("networkidle");
      expect(await violations(page)).toEqual([]);
    });
  }
}

test("Quick Add, a dialog, has no serious accessibility problems", async ({ page }) => {
  await open(page, "/applications");
  await page.getByRole("button", { name: /Quick Add/ }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  expect(await violations(page)).toEqual([]);
});

test("the Mark as done dialog has no serious accessibility problems", async ({ page }) => {
  await open(page, "/followups");
  await page.getByRole("button", { name: "Mark as done" }).first().click();
  await expect(page.getByRole("dialog")).toBeVisible();
  expect(await violations(page)).toEqual([]);
});
