import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Settings } from "./Settings";

let puts: unknown[];
let failPut: boolean;
let stored: number;

beforeEach(() => {
  document.head.querySelectorAll("meta[name=preppilot-token]").forEach((m) => m.remove());
  const meta = document.createElement("meta");
  meta.name = "preppilot-token";
  meta.content = "tok";
  document.head.append(meta);
  puts = [];
  failPut = false;
  stored = 7;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: { method?: string; body?: string }) => {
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
