import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { People } from "./People";

type Body = Record<string, unknown>;
let state: { people: Body[]; invites: Body[]; invite_only: boolean };
let calls: string[];
let refuse: string | null;

beforeEach(() => {
  document.head.querySelectorAll("meta[name=preppilot-token]").forEach((m) => m.remove());
  const meta = document.createElement("meta");
  meta.name = "preppilot-token";
  meta.content = "tok";
  document.head.append(meta);
  calls = [];
  refuse = null;
  state = {
    invite_only: true,
    people: [
      { id: "u1", name: "Vedang", email: "me@example.com", is_admin: true, disabled: false, joined_at: "2026-01-01T00:00:00Z", last_login_at: null },
      { id: "u2", name: "Friend", email: "friend@example.com", is_admin: false, disabled: false, joined_at: "2026-02-01T00:00:00Z", last_login_at: "2026-03-01T00:00:00Z" },
    ],
    invites: [{ id: "i1", email: "waiting@example.com", invited_at: "2026-03-02T00:00:00Z" }],
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: { method?: string; body?: string }) => {
      const method = init?.method ?? "GET";
      if (method !== "GET") calls.push(`${method} ${url} ${init?.body ?? ""}`.trim());
      if (refuse && method !== "GET") return { ok: false, status: 409, json: async () => ({ title: "Conflict", detail: refuse }) };
      if (url === "/api/people") return { ok: true, json: async () => ({ ...state, limit: 100 }) };
      if (url === "/api/people/invites") {
        state.invites.push({ id: "i2", email: JSON.parse(init?.body ?? "{}").email, invited_at: "2026-03-03T00:00:00Z" });
        return { ok: true, status: 201, json: async () => ({}) };
      }
      if (url.startsWith("/api/people/invites/")) {
        state.invites = [];
        return { ok: true, json: async () => ({ removed: true }) };
      }
      if (url.endsWith(":disable")) {
        state.people[1].disabled = true;
        return { ok: true, json: async () => state.people[1] };
      }
      if (url.endsWith(":enable")) {
        state.people[1].disabled = false;
        return { ok: true, json: async () => state.people[1] };
      }
      return { ok: false, status: 404, json: async () => ({ detail: "no" }) };
    }),
  );
});

function show() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <People />
    </QueryClientProvider>,
  );
}

describe("People", () => {
  it("lists who has joined and who is waiting, and says the site is invite-only", async () => {
    show();
    expect(await screen.findByText(/invite-only/i)).toBeInTheDocument();
    expect(screen.getByText("Friend")).toBeInTheDocument();
    expect(screen.getByText("waiting@example.com")).toBeInTheDocument();
    expect(screen.getByText("Owner")).toBeInTheDocument();
    expect(screen.getByText(/2 of 100 places used/)).toBeInTheDocument();
  });

  it("invites an email and clears the box", async () => {
    show();
    const box = await screen.findByLabelText(/invite by google email/i);
    await userEvent.type(box, "new@example.com");
    await userEvent.click(screen.getByRole("button", { name: "Invite" }));
    await waitFor(() => expect(calls).toContain('POST /api/people/invites {"email":"new@example.com"}'));
    await waitFor(() => expect(box).toHaveValue(""));
    expect(await screen.findByText("new@example.com")).toBeInTheDocument();
  });

  it("turns a person off and back on, but never offers that for the owner", async () => {
    show();
    await screen.findByText("Friend");
    expect(screen.getAllByRole("button", { name: "Turn off" })).toHaveLength(1);
    await userEvent.click(screen.getByRole("button", { name: "Turn off" }));
    expect(await screen.findByRole("button", { name: "Turn on" })).toBeInTheDocument();
    expect(screen.getByText("Turned off")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Turn on" }));
    expect(await screen.findByRole("button", { name: "Turn off" })).toBeInTheDocument();
  });

  it("withdraws an invitation", async () => {
    show();
    await userEvent.click(await screen.findByRole("button", { name: "Withdraw" }));
    await waitFor(() => expect(screen.queryByText("waiting@example.com")).not.toBeInTheDocument());
  });

  it("shows the server's reason when an invite is refused", async () => {
    refuse = "That address is already invited.";
    show();
    await userEvent.type(await screen.findByLabelText(/invite by google email/i), "waiting@example.com");
    await userEvent.click(screen.getByRole("button", { name: "Invite" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("That address is already invited.");
  });
});
