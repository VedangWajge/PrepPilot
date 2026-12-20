import type { APIRequestContext, Page } from "@playwright/test";

const unique = () => Math.random().toString(36).slice(2, 8);

/** A name no other test uses, so tests can share one database. */
export const named = (base: string) => `${base} ${unique()}`;

/** Calls the backend the way the page does: with the session token the served page carries. */
export async function backend(request: APIRequestContext) {
  const html = await (await request.get("/")).text();
  const token = /name="preppilot-token" content="([^"]+)"/.exec(html)?.[1];
  if (!token) throw new Error("The page carried no session token.");
  const headers = { "X-PrepPilot-Token": token };
  const get = async <T>(path: string): Promise<T> => {
    const res = await request.fetch(path, { headers });
    if (!res.ok()) throw new Error(`GET ${path} gave ${res.status()}`);
    return (await res.json()) as T;
  };
  /** The status of a request that is expected to be refused. */
  const status = async (method: "PUT" | "PATCH" | "DELETE", path: string, data?: unknown) =>
    (await request.fetch(path, { method, headers, data })).status();
  const call = async <T>(method: "POST" | "PUT" | "PATCH", path: string, data: unknown): Promise<T> => {
    const res = await request.fetch(path, { method, headers, data });
    if (!res.ok()) throw new Error(`${method} ${path} gave ${res.status()}: ${await res.text()}`);
    return (await res.json()) as T;
  };
  return { call, get, status };
}

/** Opens a route in the hash-routed app and waits for the page's main heading. */
export async function open(page: Page, hash: string) {
  await page.goto(`/#${hash}`);
  await page.locator("h1").first().waitFor();
}

export async function setTheme(page: Page, theme: "light" | "dark") {
  await page.emulateMedia({ colorScheme: theme });
}
