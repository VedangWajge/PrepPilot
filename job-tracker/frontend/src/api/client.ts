/** The only way the app talks to the backend. Adds the session token to every request. */

import { getViewingAs, VIEW_AS_HEADER } from "./viewing";

const TOKEN_PLACEHOLDER = "__PREPPILOT_TOKEN__";
export const TOKEN_HEADER = "X-PrepPilot-Token";

export class ApiError extends Error {
  readonly status: number;
  readonly detail: string;

  /** The whole problem+json body, for extras such as `conflicts` or `confirmation_required`. */
  readonly problem: Record<string, unknown>;

  constructor(status: number, title: string, detail: string, problem: Record<string, unknown> = {}) {
    super(detail || title);
    this.name = "ApiError";
    this.status = status;
    this.detail = detail;
    this.problem = problem;
  }
}

/** The token the backend wrote into the page, or null when it didn't (for example a bare build). */
export function readToken(doc: Document = document): string | null {
  const content = doc.querySelector('meta[name="preppilot-token"]')?.getAttribute("content") ?? "";
  return content && content !== TOKEN_PLACEHOLDER ? content : null;
}

/** Reloads the page so it gets a fresh sign-in or token, but never twice within 10 seconds. */
function reloadOnce(): void {
  try {
    const last = Number(sessionStorage.getItem("preppilot-reloaded") ?? "0");
    if (Date.now() - last < 10_000) return;
    sessionStorage.setItem("preppilot-reloaded", String(Date.now()));
    window.location.reload();
  } catch {
    // No storage or no reload here (for example a test): the error below still shows.
  }
}

export async function api<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  if (!path.startsWith("/api/")) throw new Error(`API paths start with /api/: ${path}`);
  const token = readToken();
  if (!token) {
    throw new ApiError(0, "No session token", "Open the app from the backend page (http://127.0.0.1:8765/).");
  }
  const headers: Record<string, string> = { [TOKEN_HEADER]: token };
  const viewing = getViewingAs();
  if (viewing) headers[VIEW_AS_HEADER] = viewing; // looking at a tracker someone shared
  if (init.body !== undefined) headers["Content-Type"] = "application/json";
  let response: Response;
  try {
    response = await fetch(path, {
      method: init.method ?? "GET",
      headers,
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });
  } catch {
    throw new ApiError(0, "Backend unreachable", "The backend isn't running. Start it and reload this page.");
  }
  if (response.status === 401) reloadOnce(); // the sign-in expired, or the backend restarted
  if (!response.ok) {
    // Errors are RFC 9457 problem+json: { title, detail }.
    const body: unknown = await response.json().catch(() => ({}));
    const problem = (body && typeof body === "object" ? body : {}) as { title?: string; detail?: string };
    throw new ApiError(
      response.status,
      problem.title ?? "Request failed",
      problem.detail ?? `HTTP ${response.status}`,
      problem as Record<string, unknown>,
    );
  }
  return (await response.json()) as T;
}
