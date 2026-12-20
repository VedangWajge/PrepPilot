import { expect, test } from "@playwright/test";
import { backend, named, open } from "./helpers";

test("a manual entry with only a company and a job title appears on the dashboard and the Kanban board", async ({ page }) => {
  const company = named("Quick Co");
  await open(page, "/applications");
  await page.getByRole("button", { name: /Quick Add/ }).click();
  const dialog = page.getByRole("dialog", { name: "Quick Add" });
  await dialog.getByLabel(/Company/).fill(company);
  await dialog.getByLabel(/Job title/).fill("Backend Engineer");
  await dialog.getByRole("button", { name: "Add application" }).click();
  await expect(page.getByRole("status").filter({ hasText: `Added ${company}` })).toBeVisible();

  // The table has it.
  await expect(page.getByRole("rowheader", { name: company })).toBeVisible();

  // The Kanban board has it, in the status Quick Add chose.
  await page.getByRole("button", { name: "Kanban" }).click();
  await expect(page.getByRole("button", { name: company, exact: true })).toBeVisible();

  // The dashboard counts it and lists it among the recent activity.
  await open(page, "/");
  await expect(page.getByText(company).first()).toBeVisible();
});

test("a Kanban card can be moved with the keyboard alone", async ({ page, request }) => {
  const company = named("Keyboard Co");
  const { call } = await backend(request);
  await call("POST", "/api/applications", { company, role: "SDE", status: "Applied" });

  await open(page, "/applications?view=kanban");
  // Keys only: focus the card's move button, open it, type the status, Tab to Move, Enter.
  await page.getByRole("button", { name: `Move ${company} to…` }).focus();
  await page.keyboard.press("Enter");
  await page.getByLabel(`Move ${company} to`).focus();
  await page.keyboard.type("Assessment");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Move", exact: true })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("status").filter({ hasText: `Moved ${company} to Assessment.` })).toBeVisible();
  const column = page.getByRole("group", { name: /^Assessment/ });
  await expect(column.getByRole("button", { name: company, exact: true })).toBeVisible();
});

test("a logged message is kept word for word, and nothing can change it afterwards", async ({ page, request }) => {
  const company = named("Notes Co");
  const { call, get, status } = await backend(request);
  const app = await call<{ id: string }>("POST", "/api/applications", { company, role: "SDE", status: "Applied" });
  const person = await call<{ id: string }>("POST", "/api/contacts", { name: "Asha Rao", email: `asha-${Date.now()}@example.test` });
  await call("POST", `/api/applications/${app.id}/contacts/${person.id}`, {});

  // Leading and trailing spaces, tabs and blank lines must survive.
  const text = "  Hi Asha,\n\n\tThanks for the call.  \n";
  await open(page, `/applications/${app.id}?tab=contacts`);
  await page.getByRole("button", { name: "Log communication" }).click();
  await page.getByLabel(/What was said/).fill(text);
  await page.getByRole("dialog").getByRole("button", { name: /^Save/ }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);

  const read = async () => (await get<{ items: Array<{ id: string; original_text: string }> }>(`/api/communications?application_id=${app.id}`)).items;
  const [entry] = await read();
  expect(entry.original_text).toBe(text);

  // No route edits or deletes it.
  for (const method of ["PUT", "PATCH", "DELETE"] as const) {
    expect([404, 405]).toContain(await status(method, `/api/communications/${entry.id}`, { original_text: "changed" }));
  }
  expect((await read())[0].original_text).toBe(text);
});

test("marking a follow-up done logs what was sent and schedules the next one", async ({ page, request }) => {
  const company = named("Chase Co");
  const { call } = await backend(request);
  const app = await call<{ id: string }>("POST", "/api/applications", { company, role: "SDE", status: "Applied" });
  await call("POST", `/api/applications/${app.id}/followups`, { due_on: "2020-01-01" });

  await open(page, "/followups");
  await expect(page.getByRole("link", { name: company })).toBeVisible();
  await expect(page.getByText(/Overdue by/).first()).toBeVisible();
  await page.getByRole("link", { name: company }).locator("xpath=ancestor::li").getByRole("button", { name: "Mark as done" }).click();
  await page.getByLabel(/What you sent/).fill("Checking in on my application.");
  await page.getByRole("button", { name: "Save and finish" }).click();

  await expect(page.getByRole("link", { name: company })).toHaveCount(0); // no longer due
  await page.getByRole("button", { name: "Upcoming" }).click();
  await expect(page.getByRole("link", { name: company })).toBeVisible(); // the next one
});
