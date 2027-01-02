import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { App } from "./App";
import type { SystemStatus } from "./api/types";

function renderAt(path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <App />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function withBackend(status: Partial<SystemStatus> | "down") {
  const meta = document.createElement("meta");
  meta.name = "preppilot-token";
  meta.content = "tok";
  document.head.append(meta);
  if (status === "down") {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
    return;
  }
  const body: SystemStatus = {
    app_version: "0.1.0",
    google: { connected: false, account: null, client_configured: false },
    sync: { ready: false, not_ready_reason: "Google isn't connected.", last_run: null },
    ...status,
  };
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => body }));
}

describe("the app shell", () => {
  it("has a skip link, a labelled main navigation and a focusable main region", () => {
    renderAt("/");
    expect(screen.getByRole("link", { name: "Skip to main content" })).toHaveAttribute("href", "#main");
    const nav = screen.getByRole("navigation", { name: "Main" });
    expect(nav).toHaveTextContent("Dashboard");
    expect(screen.getByRole("main")).toHaveAttribute("id", "main");
  });

  it("marks the current page in the navigation", () => {
    renderAt("/applications");
    expect(screen.getByRole("link", { name: "Applications" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "Dashboard" })).not.toHaveAttribute("aria-current");
  });

  it("navigates by link", async () => {
    renderAt("/");
    await userEvent.click(screen.getByRole("link", { name: "Applications" }));
    expect(screen.getByRole("heading", { name: "Applications" })).toBeInTheDocument();
  });

  it("shows a not-found page for an unknown address", () => {
    renderAt("/nope");
    expect(screen.getByRole("heading", { name: "Page not found" })).toBeInTheDocument();
  });
});

describe("the theme switch", () => {
  it("offers light, dark and system and remembers the choice", async () => {
    renderAt("/");
    expect(screen.getByRole("radio", { name: "System" })).toBeChecked();
    await userEvent.click(screen.getByRole("radio", { name: "Light" }));
    expect(document.documentElement).toHaveAttribute("data-theme", "light");
    expect(localStorage.getItem("preppilot-theme")).toBe("light");
    await userEvent.click(screen.getByRole("radio", { name: "Dark" }));
    expect(document.documentElement).toHaveAttribute("data-theme", "dark");
    expect(screen.getByRole("radio", { name: "Dark" })).toBeChecked();
    await userEvent.click(screen.getByRole("radio", { name: "System" }));
    expect(document.documentElement).not.toHaveAttribute("data-theme");
    expect(localStorage.getItem("preppilot-theme")).toBeNull();
  });
});

describe("the settings page", () => {
  it("shows a warning, with its reason, when Google isn't connected", async () => {
    withBackend({});
    renderAt("/settings");
    expect(await screen.findByText("Not connected")).toBeInTheDocument();
    expect(screen.getByText("Not ready")).toBeInTheDocument();
    expect(screen.getByText(/Google isn't connected\./)).toBeInTheDocument();
  });

  it("shows the account and the last sync when everything is ready", async () => {
    withBackend({
      google: { connected: true, account: "me@example.com", client_configured: true },
      sync: {
        ready: true,
        not_ready_reason: null,
        last_run: {
          id: "r1", started_at: "2026-12-15T16:41:33+00:00", finished_at: "2026-12-15T16:41:34+00:00",
          rows_seen: 181, created: 0, updated: 2, conflicts: [], error: null,
        },
      },
    });
    renderAt("/settings");
    expect(await screen.findByText("Connected as me@example.com")).toBeInTheDocument();
    expect(screen.getByText("Ready")).toBeInTheDocument();
    expect(screen.getByText(/181 rows, 0 new, 2 changed/)).toBeInTheDocument();
  });

  it("shows a failed last sync as a critical chip with its error", async () => {
    withBackend({
      sync: {
        ready: true, not_ready_reason: null,
        last_run: {
          id: "r2", started_at: "2026-12-15T16:41:33+00:00", finished_at: null,
          rows_seen: 0, created: 0, updated: 0, conflicts: [], error: "Sheets API is down",
        },
      },
    });
    renderAt("/settings");
    expect(await screen.findByText("Last sync failed")).toHaveTextContent("Last sync failed");
    expect(screen.getByText(/Sheets API is down/)).toBeInTheDocument();
  });

  it("tells the user when the backend can't be reached", async () => {
    withBackend("down");
    renderAt("/settings");
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Can't reach the backend"));
    expect(screen.getByRole("alert")).toHaveTextContent("isn't running");
  });

  it("renders text from the backend as text, never as HTML", async () => {
    withBackend({
      sync: {
        ready: true, not_ready_reason: null,
        last_run: {
          id: "r3", started_at: "2026-12-15T16:41:33+00:00", finished_at: null,
          rows_seen: 0, created: 0, updated: 0, conflicts: [], error: "<img src=x onerror=alert(1)>",
        },
      },
    });
    const { container } = renderAt("/settings");
    await screen.findByText(/<img src=x/);
    expect(container.querySelector("img")).toBeNull();
  });
});
