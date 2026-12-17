import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../../App";
import type { ApplicationSummary } from "../../api/types";

function app(over: Partial<ApplicationSummary> = {}): ApplicationSummary {
  return {
    id: "a1",
    company: "Acme",
    role: "Backend Engineer",
    location: null,
    work_mode: null,
    source: null,
    job_link: null,
    applied_on: "2026-12-01",
    status: "Applied",
    resume_label: null,
    next_followup_on: null,
    last_communication_on: null,
    salary: null,
    needs_review: true,
    review_reason: "Possible duplicate of Acme, Backend Engineer",
    updated_at: "2026-12-01T09:00:00Z",
    removed_from_sheet_at: null,
    pending_suggestions: 0,
    ...over,
  };
}

let flagged: ApplicationSummary[];
let requested: string[];

function setUp(list: ApplicationSummary[], failList = false) {
  flagged = list;
  requested = [];
  const meta = document.createElement("meta");
  meta.name = "preppilot-token";
  meta.content = "tok";
  document.head.append(meta);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: { method?: string }) => {
      const method = init?.method ?? "GET";
      const [path, query = ""] = url.split("?");
      requested.push(`${method} ${path}${query ? "?" + query : ""}`);
      if (path === "/api/applications") {
        if (failList) return { ok: false, status: 500, json: async () => ({ title: "Server error", detail: "Boom" }) };
        return { ok: true, json: async () => ({ total: flagged.length, items: flagged }) };
      }
      const id = path.split("/")[3];
      const found = flagged.find((i) => i.id === id)!;
      if (method === "POST" && path.endsWith("/review:clear")) {
        flagged = flagged.filter((i) => i.id !== id);
        return { ok: true, json: async () => ({ ...found, needs_review: false, review_reason: null, legacy_contact: null, sheet_notes: null, notes_long: null, job_description: null, sheet_synced_at: null, created_at: "2026-12-01T09:00:00Z", suggestions: [], activity: [] }) };
      }
      return { ok: true, json: async () => ({ ...found, legacy_contact: null, sheet_notes: null, notes_long: null, job_description: null, sheet_synced_at: null, created_at: "2026-12-01T09:00:00Z", suggestions: [], activity: [] }) };
    }),
  );
}

function renderDashboard() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={["/"]}>
        <App />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  document.head.querySelectorAll("meta[name=preppilot-token]").forEach((m) => m.remove());
});

describe("the dashboard's Needs Review list", () => {
  it("asks only for flagged applications and shows each with its reason", async () => {
    setUp([app(), app({ id: "a2", company: "(Company not in email – Indeed)", role: null, review_reason: "Missing job title" })]);
    renderDashboard();
    const list = await within(await screen.findByRole("region", { name: "Needs review" })).findByRole("list");
    expect(within(list).getByText("Acme")).toBeInTheDocument();
    expect(within(list).getByText("Possible duplicate of Acme, Backend Engineer")).toBeInTheDocument();
    expect(within(list).getByText("Company unknown (Indeed)")).toBeInTheDocument();
    expect(within(list).getByText("Missing job title")).toBeInTheDocument();
    expect(requested.some((r) => r === "GET /api/applications?needs_review=true")).toBe(true);
  });

  it("shows the count beside Dashboard in the navigation", async () => {
    setUp([app(), app({ id: "a2", company: "Globex" })]);
    renderDashboard();
    const link = await screen.findByRole("link", { name: /Dashboard.*2 need review/ });
    expect(link).toBeInTheDocument();
  });

  it("says so when nothing needs review, and shows no count", async () => {
    setUp([]);
    renderDashboard();
    expect(await screen.findByText("Nothing needs review")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Dashboard" })).toBeInTheDocument();
  });

  it("shows an error with Retry when the list cannot load", async () => {
    setUp([], true);
    renderDashboard();
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't load the review list");
    expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
  });

  it("opens the panel, and clearing the flag removes the row and the count", async () => {
    setUp([app()]);
    renderDashboard();
    await userEvent.click(await screen.findByRole("button", { name: "Acme" }));
    const panel = await screen.findByRole("dialog");
    await userEvent.click(await within(panel).findByRole("button", { name: "Clear review" }));
    await waitFor(() => expect(requested).toContain("POST /api/applications/a1/review:clear"));
    await waitFor(() => expect(screen.getByText("Nothing needs review")).toBeInTheDocument());
    expect(screen.queryByText(/need review/)).not.toBeInTheDocument();
  });
});
