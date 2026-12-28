import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { backend, named, open } from "./helpers";

// Gemini, with a fake in place of Google (e2e/server.py): its answer is canned and nothing leaves this
// computer. It is off until a key, a model name and a "terms checked" record are all in place.

async function violations(page: Page) {
  const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  return result.violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map((v) => `${v.id} (${v.impact}): ${v.help}\n  ${v.nodes.map((n) => n.target.join(" ")).slice(0, 5).join("\n  ")}`);
}

const KEY = "AIzaSy-e2e-fake-key-0123456789abcdef";

test("Gemini stays off until the key, model and terms record are set, then answers one approved request", async ({ page, request }) => {
  const { call, get } = await backend(request);
  const app = await call<{ id: string }>("POST", "/api/applications", { company: named("Gemini Co"), role: "SDE", status: "Applied" });
  const tag = Math.random().toString(36).slice(2, 8);
  const person = await call<{ id: string }>("POST", "/api/contacts", { name: "Asha Rao", email: `asha-${tag}@example.test` });
  await call("POST", `/api/applications/${app.id}/contacts/${person.id}`, {});
  await call("POST", "/api/communications", {
    application_id: app.id, contact_id: person.id, channel: "email", direction: "inbound",
    occurred_at: new Date(Date.now() - 3_600_000).toISOString(), original_text: "We can talk on Monday.",
  });

  try {
    await open(page, "/settings");
    await expect(page.getByText("Still needed:")).toBeVisible();
    expect(await violations(page)).toEqual([]);
    await page.getByLabel("API key").fill(KEY);
    await page.getByRole("button", { name: "Save key" }).click();
    await expect(page.getByRole("button", { name: "Remove key" })).toBeVisible();
    // The key is never shown again, in the page or in anything the backend returns.
    await expect(page.getByLabel("API key")).toHaveValue("");
    expect(JSON.stringify(await get("/api/settings/gemini"))).not.toContain(KEY);
    await page.getByLabel("Model name").fill("fake-model-1");
    await page.getByRole("button", { name: "Save model" }).click();
    await expect(page.getByText(/Still needed: a record that you checked/)).toBeVisible();
    await page.getByRole("button", { name: "Record" }).click();
    await expect(page.getByText("On", { exact: true })).toBeVisible();
    expect(await violations(page)).toEqual([]);

    await open(page, `/applications/${app.id}?tab=contacts`);
    await page.getByRole("button", { name: /^Summarise/ }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("radio", { name: "Gemini (Google)" })).toBeChecked();
    await expect(dialog.getByLabel(/The exact text that will be sent to Gemini/)).not.toContainText("Asha Rao");
    expect(await violations(page)).toEqual([]);
    await dialog.getByRole("button", { name: "Approve and send to Gemini (Google)" }).click();
    await expect(dialog.getByLabel("Reply (you can edit it)")).toHaveValue(/Who: Asha Rao/);
    await dialog.getByRole("button", { name: "Save as a pending summary" }).click();
    await expect(page.getByText("AI-generated · pending approval")).toBeVisible();
  } finally {
    // Leave Gemini off, so the other tests still start from the Claude hand-off.
    await request.fetch("/api/settings/gemini-key", { method: "DELETE", headers: { "X-PrepPilot-Token": (await tokenOf(request)) } });
  }
});

async function tokenOf(request: Parameters<typeof backend>[0]) {
  const html = await (await request.get("/")).text();
  return /name="preppilot-token" content="([^"]+)"/.exec(html)![1];
}
