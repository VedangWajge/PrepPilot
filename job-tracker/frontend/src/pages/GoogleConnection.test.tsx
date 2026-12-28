import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Settings } from "./Settings";

type Google = { connected: boolean; account: string | null; client_configured: boolean };
let google: Google;
let posts: string[];
let connectReply: { ok: boolean; status?: number; body: unknown };
const assign = vi.fn();

beforeEach(() => {
  document.head.querySelectorAll("meta[name=preppilot-token]").forEach((m) => m.remove());
  const meta = document.createElement("meta");
  meta.name = "preppilot-token";
  meta.content = "tok";
  document.head.append(meta);
  google = { connected: false, account: null, client_configured: true };
  posts = [];
  connectReply = { ok: true, body: { authorization_url: "https://accounts.google.com/o/oauth2/auth?state=s" } };
  assign.mockReset();
  vi.stubGlobal("location", { ...window.location, assign, reload: vi.fn() });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: { method?: string }) => {
      if (url === "/api/google/connect") {
        posts.push(url);
        return { ok: connectReply.ok, status: connectReply.status ?? 200, json: async () => connectReply.body };
      }
      if (url === "/api/google/disconnect") {
        posts.push(url);
        google = { ...google, connected: false, account: null };
        return { ok: true, json: async () => ({ revoked: true, ...google }) };
      }
      if (url === "/api/followup-settings") return { ok: true, json: async () => ({ default_interval_days: 7 }) };
      if (url === "/api/settings/gemini") {
        return { ok: true, json: async () => ({ key_set: false, model: null, terms: null, enabled: false, available: false, paused_until: null, missing: [], order: [] }) };
      }
      void init;
      return {
        ok: true,
        json: async () => ({
          app_version: "0.1.0",
          google,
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

describe("connecting Google from Settings", () => {
  it("sends the browser to Google when the backend returns an address", async () => {
    renderSettings();
    await userEvent.click(await screen.findByRole("button", { name: "Connect Google" }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith("https://accounts.google.com/o/oauth2/auth?state=s"));
    expect(posts).toEqual(["/api/google/connect"]);
  });

  it("refreshes the status instead when the backend connected locally", async () => {
    connectReply = { ok: true, body: { connected: true, account: "me@example.com", client_configured: true } };
    renderSettings();
    await userEvent.click(await screen.findByRole("button", { name: "Connect Google" }));
    await waitFor(() => expect(posts).toEqual(["/api/google/connect"]));
    expect(assign).not.toHaveBeenCalled();
  });

  it("says why it could not connect", async () => {
    connectReply = { ok: false, status: 409, body: { title: "Not set up", detail: "No Google client file." } };
    renderSettings();
    await userEvent.click(await screen.findByRole("button", { name: "Connect Google" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("No Google client file.");
    expect(assign).not.toHaveBeenCalled();
  });

  it("offers no button when no Google client is set up", async () => {
    google = { connected: false, account: null, client_configured: false };
    renderSettings();
    expect(await screen.findByText("No Google client is set up yet.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Connect Google" })).not.toBeInTheDocument();
  });

  it("shows the account and disconnects", async () => {
    google = { connected: true, account: "me@example.com", client_configured: true };
    renderSettings();
    expect(await screen.findByText("Connected as me@example.com")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Disconnect" }));
    await waitFor(() => expect(posts).toEqual(["/api/google/disconnect"]));
    expect(await screen.findByRole("button", { name: "Connect Google" })).toBeInTheDocument();
  });
});
