/** The only way the app talks to the backend. Adds the session token to every request. */

const TOKEN_PLACEHOLDER = "__PREPPILOT_TOKEN__";
export const TOKEN_HEADER = "X-PrepPilot-Token";

export class ApiError extends Error {
  readonly status: number;
  readonly detail: string;

  constructor(status: number, title: string, detail: string) {
    super(detail || title);
    this.name = "ApiError";
    this.status = status;
    this.detail = detail;
  }
}

/** The token the backend wrote into the page, or null when it didn't (for example a bare build). */
export function readToken(doc: Document = document): string | null {
  const content = doc.querySelector('meta[name="preppilot-token"]')?.getAttribute("content") ?? "";
  return content && content !== TOKEN_PLACEHOLDER ? content : null;
}

export async function api<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  if (!path.startsWith("/api/")) throw new Error(`API paths start with /api/: ${path}`);
  const token = readToken();
  if (!token) {
    throw new ApiError(0, "No session token", "Open the app from the backend page (http://127.0.0.1:8765/).");
  }
  const headers: Record<string, string> = { [TOKEN_HEADER]: token };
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
  if (!response.ok) {
    // Errors are RFC 9457 problem+json: { title, detail }.
    const problem = (await response.json().catch(() => ({}))) as { title?: string; detail?: string };
    throw new ApiError(response.status, problem.title ?? "Request failed", problem.detail ?? `HTTP ${response.status}`);
  }
  return (await response.json()) as T;
}
