import { describe, expect, it, vi } from "vitest";
import { ApiError, api, readToken, TOKEN_HEADER } from "./client";

function setToken(content: string) {
  const meta = document.createElement("meta");
  meta.name = "preppilot-token";
  meta.content = content;
  document.head.append(meta);
}

function mockFetch(response: Partial<Response> & { json?: () => Promise<unknown> }) {
  const fn = vi.fn().mockResolvedValue(response);
  vi.stubGlobal("fetch", fn);
  return fn;
}

describe("readToken", () => {
  it("reads the token the backend wrote into the page", () => {
    setToken("abc123");
    expect(readToken()).toBe("abc123");
  });
  it("treats the unfilled placeholder as no token", () => {
    setToken("__PREPPILOT_TOKEN__");
    expect(readToken()).toBeNull();
  });
  it("returns null with no tag at all", () => {
    expect(readToken()).toBeNull();
  });
});

describe("api", () => {
  it("sends the token header and returns the parsed body", async () => {
    setToken("tok");
    const fetchMock = mockFetch({ ok: true, json: async () => ({ status: "ok" }) });
    await expect(api("/api/health")).resolves.toEqual({ status: "ok" });
    const [path, init] = fetchMock.mock.calls[0];
    expect(path).toBe("/api/health");
    expect(init.headers[TOKEN_HEADER]).toBe("tok");
    expect(init.method).toBe("GET");
  });

  it("sends a JSON body with the right content type", async () => {
    setToken("tok");
    const fetchMock = mockFetch({ ok: true, json: async () => ({}) });
    await api("/api/settings", { method: "PUT", body: { sheet_id: "x" } });
    const init = fetchMock.mock.calls[0][1];
    expect(init.body).toBe('{"sheet_id":"x"}');
    expect(init.headers["Content-Type"]).toBe("application/json");
  });

  it("never sends a request without a token", async () => {
    const fetchMock = mockFetch({ ok: true, json: async () => ({}) });
    await expect(api("/api/health")).rejects.toMatchObject({ name: "ApiError", status: 0 });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("refuses paths outside /api/, so the token can't be sent anywhere else", async () => {
    setToken("tok");
    const fetchMock = mockFetch({ ok: true, json: async () => ({}) });
    await expect(api("https://evil.example/api/x")).rejects.toThrow("/api/");
    await expect(api("/other")).rejects.toThrow("/api/");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("turns a problem+json error into an ApiError with its detail", async () => {
    setToken("tok");
    mockFetch({ ok: false, status: 409, json: async () => ({ title: "Conflict", detail: "No Sheet has been set." }) });
    const error = await api("/api/sync/sheet", { method: "POST" }).catch((e) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 409, detail: "No Sheet has been set.", message: "No Sheet has been set." });
  });

  it("keeps the whole problem body, so callers can read extras such as conflicts", async () => {
    setToken("tok");
    const conflicts = [{ field: "role", expected: "SDE", current: "SDE II" }];
    mockFetch({ ok: false, status: 409, json: async () => ({ title: "Conflict", detail: "Changed.", conflicts }) });
    const error = (await api("/api/applications/a1", { method: "PATCH", body: {} }).catch((e) => e)) as ApiError;
    expect(error.problem.conflicts).toEqual(conflicts);
  });

  it("copes with an error body that isn't JSON", async () => {
    setToken("tok");
    mockFetch({
      ok: false,
      status: 502,
      json: async () => {
        throw new Error("not json");
      },
    });
    await expect(api("/api/health")).rejects.toMatchObject({ status: 502, detail: "HTTP 502" });
  });

  it("says the backend is unreachable when fetch itself fails", async () => {
    setToken("tok");
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
    await expect(api("/api/health")).rejects.toMatchObject({ status: 0, detail: expect.stringContaining("isn't running") });
  });
});

describe("a 401 (sign-in expired or backend restarted)", () => {
  it("reloads the page once, and not again within 10 seconds", async () => {
    setToken("abc123");
    sessionStorage.clear();
    const reload = vi.fn();
    vi.stubGlobal("location", { ...window.location, reload });
    mockFetch({ ok: false, status: 401, json: async () => ({ title: "Unauthorized", detail: "Sign in required." }) });
    await expect(api("/api/dashboard")).rejects.toMatchObject({ status: 401 });
    await expect(api("/api/dashboard")).rejects.toMatchObject({ status: 401 });
    expect(reload).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });
});
