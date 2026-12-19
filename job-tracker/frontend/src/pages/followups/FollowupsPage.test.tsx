import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FollowupItem } from "../../api/types";
import { FollowupsPage } from "./FollowupsPage";

const item = (over: Partial<FollowupItem> = {}): FollowupItem => ({
  id: "f1", application_id: "a1", company: "Acme", role: "Backend Engineer", application_status: "Applied",
  application_contact_id: "l1", contact_id: "c1", contact_name: "Asha Rao", due_on: "2026-12-15", interval_days: 7,
  state: "scheduled", display_state: "overdue", overdue_days: 5, channel_used: null, completed_at: null, communication_id: null,
  created_at: "2026-12-01T09:00:00Z", ...over,
});

let calls: Array<{ method: string; url: string; body: unknown }>;
let lists: Record<string, FollowupItem[]>;
let fail: boolean;

function setUp(byState: Record<string, FollowupItem[]>) {
  lists = byState;
  calls = [];
  fail = false;
  const meta = document.createElement("meta");
  meta.name = "preppilot-token";
  meta.content = "tok";
  document.head.append(meta);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: { method?: string; body?: string }) => {
      const method = init?.method ?? "GET";
      calls.push({ method, url, body: init?.body ? JSON.parse(init.body) : undefined });
      if (fail) return { ok: false, status: 500, json: async () => ({ title: "Server error", detail: "Something broke." }) };
      if (method === "GET") {
        const state = new URL(url, "http://x").searchParams.get("state") ?? "due";
        const items = lists[state] ?? [];
        return { ok: true, json: async () => ({ today: "2026-12-20", total: items.length, items }) };
      }
      return { ok: true, json: async () => ({}) };
    }),
  );
}

function renderPage(path = "/followups") {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <FollowupsPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  document.head.querySelectorAll("meta[name=preppilot-token]").forEach((m) => m.remove());
});

describe("the Follow-ups page", () => {
  it("lists what is due, with words for how late it is and a link to the application", async () => {
    setUp({ due: [item()] });
    renderPage();
    expect(await screen.findByRole("link", { name: "Acme" })).toHaveAttribute("href", "/applications/a1");
    expect(screen.getByText("Overdue by 5 days")).toBeInTheDocument();
    expect(screen.getByText("1 follow-up")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Due" })).toHaveAttribute("aria-pressed", "true");
  });

  it("says what an empty view means", async () => {
    setUp({});
    renderPage();
    expect(await screen.findByText("No follow-ups due")).toBeInTheDocument();
  });

  it("opens the view named in the address", async () => {
    setUp({ paused: [item({ state: "paused_reply_received", display_state: "paused_reply_received", overdue_days: 0 })] });
    renderPage("/followups?state=paused");
    expect(await screen.findByText("Reply received: review")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Resume" })).toBeInTheDocument();
    expect(screen.getByText(/They replied after your last message/)).toBeInTheDocument();
  });

  it("switches views", async () => {
    setUp({ due: [], upcoming: [item({ display_state: "scheduled", overdue_days: 0, due_on: "2026-12-27" })] });
    renderPage();
    await screen.findByText("No follow-ups due");
    await userEvent.click(screen.getByRole("button", { name: "Upcoming" }));
    expect(await screen.findByRole("link", { name: "Acme" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Upcoming" })).toHaveAttribute("aria-pressed", "true");
  });

  it("offers no actions on finished follow-ups", async () => {
    setUp({ history: [item({ state: "done", display_state: "done", overdue_days: 0, channel_used: "email" })] });
    renderPage("/followups?state=history");
    expect(await screen.findByText(/sent by email/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Mark as done" })).not.toBeInTheDocument();
  });

  it("cancels a follow-up and reloads the list", async () => {
    setUp({ due: [item()] });
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(calls.some((c) => c.method === "POST" && c.url.includes("f1:cancel"))).toBe(true));
  });

  it("marks one done only with the text that was sent, and sends it untrimmed", async () => {
    setUp({ due: [item()] });
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: "Mark as done" }));
    const text = screen.getByLabelText(/What you sent/);
    await userEvent.type(text, "  Hello again ");
    await userEvent.click(screen.getByRole("button", { name: "Save and finish" }));
    await waitFor(() => expect(calls.some((c) => c.url.includes("f1:complete"))).toBe(true));
    const sent = calls.find((c) => c.url.includes("f1:complete"))!.body as Record<string, unknown>;
    expect(sent.original_text).toBe("  Hello again ");
    expect(sent.direction).toBe("outbound");
    expect(sent.schedule_next).toBe(true);
  });

  it("shows a problem with a retry when loading fails", async () => {
    setUp({});
    fail = true;
    renderPage();
    expect(await screen.findByRole("alert")).toHaveTextContent("Nothing was changed.");
    expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
  });
});
