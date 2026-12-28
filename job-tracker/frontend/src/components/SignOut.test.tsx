import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SignOut } from "./SignOut";

function renderIt(hosted: boolean) {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => ({ hosted }) }));
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <SignOut />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  const meta = document.createElement("meta");
  meta.name = "preppilot-token";
  meta.content = "tok";
  document.head.append(meta);
});
afterEach(() => {
  document.head.querySelectorAll("meta[name=preppilot-token]").forEach((m) => m.remove());
  vi.unstubAllGlobals();
});

describe("Sign out", () => {
  it("is a form that posts to /logout on the hosted site", async () => {
    renderIt(true);
    const button = await screen.findByRole("button", { name: "Sign out" });
    expect(button.closest("form")).toHaveAttribute("action", "/logout");
    expect(button.closest("form")).toHaveAttribute("method", "post");
  });

  it("is not there on your own computer", async () => {
    renderIt(false);
    await vi.waitFor(() => expect(fetch).toHaveBeenCalled());
    expect(screen.queryByRole("button", { name: "Sign out" })).not.toBeInTheDocument();
  });
});
