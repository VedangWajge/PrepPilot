import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "./App";

const DETAIL = {
  id: "a1", company: "Acme", role: "SDE", status: "Applied", location: "Pune", work_mode: "Hybrid",
  source: "LinkedIn", job_link: null, applied_on: "2026-12-01", salary: "12 LPA", resume_label: null,
  followup_due_on: null, next_followup_on: null, reply_received: false, needs_review: false,
  review_reason: null, updated_at: "2026-12-02T10:00:00+00:00", removed_from_sheet_at: null,
  pending_suggestions: 0, last_communication_on: null, legacy_contact: null,
  sheet_notes: null, notes_long: "my own note", job_description: null, sheet_synced_at: null,
  created_at: "2026-12-01T10:00:00+00:00", contacts: [], communications: [], followups: [],
  followup_interval_days: null, suggestions: [], activity: [],
};

function backend(role: "viewer" | "owner") {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (url === "/api/system/status") return { ok: true, json: async () => ({ app_version: "0.1.0", hosted: true, role }) };
      if (url.startsWith("/api/applications/a1")) return { ok: true, json: async () => DETAIL };
      if (url.startsWith("/api/applications")) return { ok: true, json: async () => ({ total: 0, items: [] }) };
      return { ok: true, json: async () => ({}) };
    }),
  );
}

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

beforeEach(() => {
  document.head.querySelectorAll("meta[name=preppilot-token]").forEach((m) => m.remove());
  const meta = document.createElement("meta");
  meta.name = "preppilot-token";
  meta.content = "tok";
  document.head.append(meta);
});

describe("a view-only guest", () => {
  it("sees only the dashboard and applications, and says it is view only", async () => {
    backend("viewer");
    renderAt("/applications");
    expect(await screen.findByText("View only")).toBeInTheDocument();
    const nav = screen.getByRole("navigation", { name: "Main" });
    expect(nav).toHaveTextContent("Dashboard");
    expect(nav).toHaveTextContent("Applications");
    for (const hidden of ["Contacts", "Follow-ups", "Settings"]) expect(nav).not.toHaveTextContent(hidden);
    expect(screen.queryByRole("button", { name: /Quick add|Add application/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Sync now/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Kanban" })).not.toBeInTheDocument();
  });

  it("is told that pages for the owner are not available", async () => {
    backend("viewer");
    renderAt("/settings");
    expect(await screen.findByText("This page is not available to view-only guests.")).toBeInTheDocument();
    expect(screen.queryByText("Connect Google")).not.toBeInTheDocument();
  });

  it("reads one application without any form or action", async () => {
    backend("viewer");
    renderAt("/applications/a1");
    expect(await screen.findByRole("heading", { name: "Acme" })).toBeInTheDocument();
    expect(await screen.findByText("my own note")).toBeInTheDocument();
    expect(screen.getByText("12 LPA")).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Save|Change status|Add contact/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "Contacts" })).not.toBeInTheDocument();
  });
});

describe("the owner", () => {
  it("still has the full menu", async () => {
    backend("owner");
    renderAt("/applications");
    expect(await screen.findByRole("link", { name: "Settings" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Contacts" })).toBeInTheDocument();
    expect(screen.queryByText("View only")).not.toBeInTheDocument();
  });
});

describe("looking at a tracker someone shared", () => {
  it("says whose it is, is view only, and goes back to your own", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "/api/system/status") return { ok: true, json: async () => ({ app_version: "0.1.0", hosted: true, role: "viewer", viewing: "Ann" }) };
        if (url === "/api/shared") return { ok: true, json: async () => ({ trackers: [] }) };
        return { ok: true, json: async () => ({ total: 0, items: [] }) };
      }),
    );
    renderAt("/applications");
    expect(await screen.findByText(/looking at/i)).toHaveTextContent("Ann");
    expect(screen.getByText("View only")).toBeInTheDocument();
    expect(screen.getByRole("navigation", { name: "Main" })).not.toHaveTextContent("Shared with me");
    expect(screen.getByRole("button", { name: "Back to my tracker" })).toBeInTheDocument();
  });

  it("offers Shared with me to someone with their own account", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "/api/system/status") {
          return { ok: true, json: async () => ({ app_version: "0.1.0", hosted: true, role: "owner", user: { name: "Ben", email: "b@example.com", is_admin: false }, google: { connected: false, account: null, client_configured: true }, sync: { ready: false, not_ready_reason: null, last_run: null } }) };
        }
        return { ok: true, json: async () => ({ total: 0, items: [] }) };
      }),
    );
    renderAt("/applications");
    expect(await screen.findByRole("link", { name: "Shared with me" })).toBeInTheDocument();
  });
});
