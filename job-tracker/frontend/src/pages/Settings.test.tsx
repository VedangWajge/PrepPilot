import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Settings } from "./Settings";

let puts: unknown[];
let failPut: boolean;
let stored: number;
let gemini: Record<string, unknown>;
let geminiCalls: Array<{ url: string; method: string; body: Record<string, unknown> | null }>;

const GEMINI_OFF = {
  key_set: false, model: null, terms: null, enabled: false, available: false, paused_until: null,
  missing: ["a key", "a model name", "a record that you checked Google's terms and they were acceptable"],
  order: ["gemini", "claude_handoff"],
};

beforeEach(() => {
  document.head.querySelectorAll("meta[name=preppilot-token]").forEach((m) => m.remove());
  const meta = document.createElement("meta");
  meta.name = "preppilot-token";
  meta.content = "tok";
  document.head.append(meta);
  puts = [];
  failPut = false;
  stored = 7;
  gemini = { ...GEMINI_OFF };
  geminiCalls = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: { method?: string; body?: string }) => {
      if (url.startsWith("/api/settings/")) {
        const body = init?.body ? (JSON.parse(init.body) as Record<string, unknown>) : null;
        geminiCalls.push({ url, method: init?.method ?? "GET", body });
        if (url === "/api/settings/gemini-key" && init?.method === "POST") gemini = { ...gemini, key_set: true };
        if (url === "/api/settings/gemini-key" && init?.method === "DELETE") gemini = { ...gemini, key_set: false };
        if (url === "/api/settings/gemini" && init?.method === "PUT") {
          if (body?.model) gemini = { ...gemini, model: body.model };
          if (body?.terms) gemini = { ...gemini, terms: body.terms };
        }
        return { ok: true, json: async () => gemini };
      }
      if (url === "/api/followup-settings" && init?.method === "PUT") {
        if (failPut) return { ok: false, status: 422, json: async () => ({ title: "Invalid", detail: "Use 1 to 365 days." }) };
        const body = JSON.parse(init.body ?? "{}");
        puts.push(body);
        stored = body.default_interval_days;
        return { ok: true, json: async () => ({ default_interval_days: stored }) };
      }
      if (url === "/api/followup-settings") return { ok: true, json: async () => ({ default_interval_days: stored }) };
      return {
        ok: true,
        json: async () => ({
          app_version: "0.1.0",
          google: { connected: false, account: null },
          sync: { ready: false, not_ready_reason: "Not connected", last_run: null },
        }),
      };
    }),
  );
});

function renderSettings() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <Settings />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("the follow-up interval setting", () => {
  it("shows the saved default and saves a new one", async () => {
    renderSettings();
    const input = await screen.findByLabelText("Follow-up interval");
    await waitFor(() => expect(input).toHaveValue(7));
    const save = screen.getByRole("button", { name: "Save" });
    expect(save).toBeDisabled();
    await userEvent.clear(input);
    await userEvent.type(input, "10");
    await userEvent.click(save);
    await waitFor(() => expect(puts).toEqual([{ default_interval_days: 10 }]));
    expect(await screen.findByText("Saved.")).toBeInTheDocument();
  });

  it("will not save a number outside 1 to 365", async () => {
    renderSettings();
    const input = await screen.findByLabelText("Follow-up interval");
    await waitFor(() => expect(input).toHaveValue(7));
    await userEvent.clear(input);
    await userEvent.type(input, "400");
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
    expect(input).toHaveAttribute("aria-invalid", "true");
  });

  it("shows the server's reason when the save fails", async () => {
    renderSettings();
    failPut = true;
    const input = await screen.findByLabelText("Follow-up interval");
    await waitFor(() => expect(input).toHaveValue(7));
    await userEvent.clear(input);
    await userEvent.type(input, "9");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText(/Nothing was changed\./)).toBeInTheDocument();
  });
});

describe("the Gemini setting", () => {
  it("starts off and says what is still needed", async () => {
    renderSettings();
    expect(await screen.findByText("Off")).toBeInTheDocument();
    expect(screen.getByText(/Still needed: a key; a model name; a record that you checked/)).toBeInTheDocument();
  });

  it("sends the key once, empties the box, and never shows it again", async () => {
    renderSettings();
    const box = await screen.findByLabelText("API key");
    expect(box).toHaveAttribute("type", "password");
    await userEvent.type(box, "AIzaSy-test-key-0123456789abcdefghij");
    await userEvent.click(screen.getByRole("button", { name: "Save key" }));
    expect(await screen.findByRole("button", { name: "Remove key" })).toBeInTheDocument();
    expect(box).toHaveValue("");
    expect(geminiCalls.find((c) => c.url === "/api/settings/gemini-key" && c.method === "POST")?.body).toEqual({ key: "AIzaSy-test-key-0123456789abcdefghij" });
    expect(document.body.textContent).not.toContain("AIzaSy-test-key");
    await userEvent.click(screen.getByRole("button", { name: "Remove key" }));
    await waitFor(() => expect(geminiCalls.some((c) => c.method === "DELETE")).toBe(true));
  });

  it("records the model and the day the terms were checked, with the outcome", async () => {
    renderSettings();
    await userEvent.type(await screen.findByLabelText("Model name"), "some-model");
    await userEvent.click(screen.getByRole("button", { name: "Save model" }));
    await waitFor(() => expect(geminiCalls.find((c) => c.method === "PUT")?.body).toEqual({ model: "some-model" }));
    expect(screen.getByRole("link", { name: /current terms for the Gemini API/ })).toHaveAttribute("rel", "noopener noreferrer");
    await userEvent.click(screen.getByRole("radio", { name: /They are not acceptable/ }));
    await userEvent.click(screen.getByRole("button", { name: "Record" }));
    await waitFor(() => {
      const put = geminiCalls.filter((c) => c.method === "PUT").at(-1)!;
      expect(put.body).toMatchObject({ terms: { outcome: "not_ok" } });
    });
    expect(await screen.findByText(/not acceptable\./)).toBeInTheDocument();
  });

  it("shows On, and the choice of which to use first, only once everything is set", async () => {
    gemini = { ...GEMINI_OFF, key_set: true, model: "m", terms: { checked_on: "2026-12-20", outcome: "ok" }, enabled: true, available: true, missing: [] };
    renderSettings();
    expect(await screen.findByText("On")).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText("Use first"), "claude_handoff");
    await waitFor(() => expect(geminiCalls.find((c) => c.url === "/api/settings/ai-provider")?.body).toEqual({ first: "claude_handoff" }));
  });

  it("says when Gemini is paused after a quota limit", async () => {
    gemini = { ...GEMINI_OFF, key_set: true, model: "m", terms: { checked_on: "2026-12-20", outcome: "ok" }, enabled: true, available: false, paused_until: "2026-12-30T10:00:00Z", missing: [] };
    renderSettings();
    expect(await screen.findByText(/Paused until/)).toBeInTheDocument();
  });
});
