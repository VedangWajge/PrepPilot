import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GettingStarted } from "./GettingStarted";

type Status = Record<string, unknown>;
let status: Status;
let calls: string[];

function base(over: Status = {}): Status {
  return {
    app_version: "1", hosted: true, role: "owner",
    user: { name: "Friend", email: "f@example.com", is_admin: false },
    google: { connected: false, account: null, client_configured: true },
    sync: { ready: false, not_ready_reason: "x", last_run: null },
    onboarding: { copy_url: "https://docs.google.com/spreadsheets/d/abc/copy", sheet_set: false, dismissed: false },
    ...over,
  };
}

beforeEach(() => {
  document.head.querySelectorAll("meta[name=preppilot-token]").forEach((m) => m.remove());
  const meta = document.createElement("meta");
  meta.name = "preppilot-token";
  meta.content = "tok";
  document.head.append(meta);
  status = base();
  calls = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: { method?: string; body?: string }) => {
      const method = init?.method ?? "GET";
      if (method !== "GET") calls.push(`${method} ${url} ${init?.body ?? ""}`.trim());
      if (url === "/api/system/status") return { ok: true, json: async () => status };
      if (url === "/api/settings" && method === "PUT") {
        const body = JSON.parse(init?.body ?? "{}");
        const onboarding = status.onboarding as Record<string, unknown>;
        if (body.sheet_id) status = base({ onboarding: { ...onboarding, sheet_set: true } });
        if (body.onboarding_dismissed) status = base({ onboarding: { ...onboarding, dismissed: true } });
        return { ok: true, json: async () => ({}) };
      }
      return { ok: true, json: async () => ({}) };
    }),
  );
});

function show() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <GettingStarted />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("Get started", () => {
  it("shows the steps to a new person, with the copy link opening safely in a new tab", async () => {
    show();
    expect(await screen.findByRole("heading", { name: "Get started" })).toBeInTheDocument();
    const copy = screen.getByRole("link", { name: "Make a copy" });
    expect(copy).toHaveAttribute("href", "https://docs.google.com/spreadsheets/d/abc/copy");
    expect(copy).toHaveAttribute("rel", expect.stringContaining("noopener"));
    expect(screen.getByRole("button", { name: "Connect Google" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sync now" })).toBeDisabled(); // not ready yet
  });

  it("saves the pasted sheet link and marks that step done", async () => {
    show();
    await userEvent.type(await screen.findByLabelText("Link of your tracker sheet"), "https://docs.google.com/spreadsheets/d/xyz/edit");
    await userEvent.click(screen.getByRole("button", { name: "Save link" }));
    await waitFor(() => expect(calls).toContain('PUT /api/settings {"sheet_id":"https://docs.google.com/spreadsheets/d/xyz/edit"}'));
    await waitFor(() => expect(screen.queryByLabelText("Link of your tracker sheet")).not.toBeInTheDocument());
  });

  it("can be skipped, and stays away afterwards", async () => {
    show();
    await userEvent.click(await screen.findByRole("button", { name: /skip/i }));
    await waitFor(() => expect(screen.queryByRole("heading", { name: "Get started" })).not.toBeInTheDocument());
    expect(calls).toContain('PUT /api/settings {"onboarding_dismissed":true}');
  });

  it("says to ask the owner when there is no template link", async () => {
    status = base({ onboarding: { copy_url: null, sheet_set: false, dismissed: false } });
    show();
    expect(await screen.findByText(/ask the owner for the template link/i)).toBeInTheDocument();
  });

  it("is not shown once the first sync has brought applications in, to a guest, or locally", async () => {
    status = base({ sync: { ready: true, not_ready_reason: null, last_run: { error: null, rows_seen: 5, created: 5, updated: 0, started_at: "2026-01-01T00:00:00Z" } } });
    const { unmount } = show();
    await waitFor(() => expect(calls).toEqual([]));
    expect(screen.queryByRole("heading", { name: "Get started" })).not.toBeInTheDocument();
    unmount();
    status = base({ role: "viewer", user: null });
    show();
    expect(screen.queryByRole("heading", { name: "Get started" })).not.toBeInTheDocument();
  });
});

describe("Get started: problems and the script", () => {
  it("explains a failed sync in plain words", async () => {
    status = base({ google: { connected: true, account: "f@example.com", client_configured: true }, onboarding: { copy_url: null, sheet_set: true, dismissed: false } });
    const original = globalThis.fetch;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: { method?: string; body?: string }) => {
        if (url === "/api/sync/sheet") return { ok: false, status: 502, json: async () => ({ title: "Bad Gateway", detail: "The sync failed: The Sheet returned no application rows, so nothing was changed." }) };
        return (original as unknown as (u: string, i?: unknown) => Promise<unknown>)(url, init);
      }),
    );
    show();
    await userEvent.click(await screen.findByRole("button", { name: "Sync now" }));
    expect(await screen.findByRole("status")).toHaveTextContent(/Gmail reader/);
  });

  it("copies the script when the copy came without it", async () => {
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
    const original = globalThis.fetch;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: unknown) => {
        if (url === "/api/onboarding/script") return { ok: true, text: async () => "function setup() {}" };
        return (original as unknown as (u: string, i?: unknown) => Promise<unknown>)(url, init);
      }),
    );
    show();
    await userEvent.click(await screen.findByText("The script is missing or empty?"));
    await userEvent.click(screen.getByRole("button", { name: "Copy the Gmail reader script" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith("function setup() {}"));
    expect(await screen.findByText(/Copied/)).toBeInTheDocument();
  });
});
