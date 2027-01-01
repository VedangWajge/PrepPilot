import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getViewingAs, setViewingAs } from "../../api/viewing";
import { Sharing } from "./Sharing";
import { SharedWithMe } from "./SharedWithMe";

let shares: Array<{ id: string; email: string; shared_at: string }>;
let trackers: Array<{ id: string; name: string; email: string; shared_at: string }>;
let sent: Array<{ url: string; method: string; headers: Record<string, string> }>;
let refuse: string | null;

beforeEach(() => {
  document.head.querySelectorAll("meta[name=preppilot-token]").forEach((m) => m.remove());
  const meta = document.createElement("meta");
  meta.name = "preppilot-token";
  meta.content = "tok";
  document.head.append(meta);
  setViewingAs(null);
  shares = [{ id: "s1", email: "mentor@example.com", shared_at: "2026-03-01T00:00:00Z" }];
  trackers = [{ id: "u9", name: "Ann", email: "ann@example.com", shared_at: "2026-03-01T00:00:00Z" }];
  sent = [];
  refuse = null;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string }) => {
      const method = init?.method ?? "GET";
      sent.push({ url, method, headers: init?.headers ?? {} });
      if (refuse && method !== "GET") return { ok: false, status: 409, json: async () => ({ title: "Conflict", detail: refuse }) };
      if (url === "/api/sharing" && method === "GET") return { ok: true, json: async () => ({ limit: 20, shares }) };
      if (url === "/api/sharing") {
        shares.push({ id: "s2", email: JSON.parse(init?.body ?? "{}").email, shared_at: "2026-03-02T00:00:00Z" });
        return { ok: true, status: 201, json: async () => ({}) };
      }
      if (url.startsWith("/api/sharing/")) {
        shares = [];
        return { ok: true, json: async () => ({ removed: true }) };
      }
      if (url === "/api/shared") return { ok: true, json: async () => ({ trackers }) };
      return { ok: true, json: async () => ({}) };
    }),
  );
});

function show(ui: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={["/shared"]}>
        <Routes>
          <Route path="/shared" element={ui} />
          <Route path="/" element={<p>Your own dashboard</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("Sharing", () => {
  it("shares with an email, lists it, and stops sharing", async () => {
    show(<Sharing />);
    expect(await screen.findByText("mentor@example.com")).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText(/share with a google email/i), "new@example.com");
    await userEvent.click(screen.getByRole("button", { name: "Share" }));
    expect(await screen.findByText("new@example.com")).toBeInTheDocument();
    await userEvent.click(screen.getAllByRole("button", { name: "Stop sharing" })[0]);
    await waitFor(() => expect(screen.getByText("You haven't shared with anyone.")).toBeInTheDocument());
  });

  it("shows why a share was refused", async () => {
    refuse = "You have already shared with that address.";
    show(<Sharing />);
    await userEvent.type(await screen.findByLabelText(/share with a google email/i), "mentor@example.com");
    await userEvent.click(screen.getByRole("button", { name: "Share" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("already shared");
  });
});

describe("Shared with me", () => {
  it("lists who shared, and opening one switches the whole app to their tracker", async () => {
    show(<SharedWithMe />);
    await userEvent.click(await screen.findByRole("button", { name: "Open" }));
    expect(await screen.findByText("Your own dashboard")).toBeInTheDocument(); // went to the dashboard
    expect(getViewingAs()).toBe("u9");
  });

  it("every request while viewing names whose tracker it is, and none does afterwards", async () => {
    setViewingAs("u9");
    show(<SharedWithMe />);
    await screen.findByText("Ann");
    expect(sent.every((s) => s.headers["X-PrepPilot-View-As"] === "u9")).toBe(true);
    setViewingAs(null);
    sent.length = 0;
    const { unmount } = show(<SharedWithMe />);
    await waitFor(() => expect(sent.length).toBeGreaterThan(0));
    expect(sent.some((s) => "X-PrepPilot-View-As" in s.headers)).toBe(false);
    unmount();
  });

  it("says so when nobody has shared anything", async () => {
    trackers = [];
    show(<SharedWithMe />);
    expect(await screen.findByText(/nobody has shared a tracker with you yet/i)).toBeInTheDocument();
  });
});
