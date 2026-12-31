import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Account } from "./Account";

let me: { name: string; email: string; is_admin: boolean };
let calls: string[];
const assign = vi.fn();

beforeEach(() => {
  document.head.querySelectorAll("meta[name=preppilot-token]").forEach((m) => m.remove());
  const meta = document.createElement("meta");
  meta.name = "preppilot-token";
  meta.content = "tok";
  document.head.append(meta);
  me = { name: "Friend", email: "friend@example.com", is_admin: false };
  calls = [];
  assign.mockReset();
  vi.stubGlobal("location", { ...window.location, assign });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: { method?: string; body?: string }) => {
      const method = init?.method ?? "GET";
      if (method !== "GET") calls.push(`${method} ${url} ${init?.body ?? ""}`.trim());
      if (url === "/api/me" && method === "GET") return { ok: true, json: async () => me };
      if (url === "/api/me" && method === "PUT") {
        me = { ...me, name: JSON.parse(init?.body ?? "{}").name };
        return { ok: true, json: async () => me };
      }
      if (url === "/api/me:delete") return { ok: true, json: async () => ({ deleted: true }) };
      return { ok: false, status: 404, json: async () => ({ detail: "no" }) };
    }),
  );
});

function show() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <Account />
    </QueryClientProvider>,
  );
}

describe("Account", () => {
  it("renames you", async () => {
    show();
    const box = await screen.findByLabelText("Your name");
    await userEvent.clear(box);
    await userEvent.type(box, "Fri Day");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(calls).toContain('PUT /api/me {"name":"Fri Day"}'));
    expect(await screen.findByText("Saved.")).toBeInTheDocument();
  });

  it("only deletes after you type the word, and then leaves", async () => {
    show();
    await userEvent.click(await screen.findByRole("button", { name: /delete my account/i }));
    const button = screen.getByRole("button", { name: "Delete everything" });
    expect(button).toBeDisabled();
    await userEvent.type(screen.getByLabelText(/type delete to confirm/i), "delete");
    expect(button).toBeEnabled();
    await userEvent.click(button);
    await waitFor(() => expect(calls).toContain('POST /api/me:delete {"confirm":"delete"}'));
    await waitFor(() => expect(assign).toHaveBeenCalledWith("/"));
  });

  it("does not offer the owner a way to delete the account", async () => {
    me = { ...me, is_admin: true };
    show();
    await screen.findByLabelText("Your name");
    expect(screen.queryByRole("button", { name: /delete my account/i })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Download my data" })).toBeInTheDocument();
  });
});
