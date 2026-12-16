import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ApplicationDetail } from "../api/types";
import { QuickAdd } from "./QuickAdd";

interface Sent {
  method: string;
  path: string;
  body: Record<string, unknown>;
}
let sent: Sent[];
let reply: { ok: boolean; status?: number; body: Record<string, unknown> };

function setUp() {
  sent = [];
  reply = { ok: true, body: { id: "n1", company: "Acme", role: "Backend Engineer", needs_review: false, review_reason: null } };
  const meta = document.createElement("meta");
  meta.name = "preppilot-token";
  meta.content = "tok";
  document.head.append(meta);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: { method?: string; body?: string }) => {
      sent.push({ method: init?.method ?? "GET", path: url, body: init?.body ? JSON.parse(init.body) : {} });
      return reply.ok
        ? { ok: true, json: async () => reply.body as unknown as ApplicationDetail }
        : { ok: false, status: reply.status, json: async () => reply.body };
    }),
  );
}

function Where() {
  const l = useLocation();
  return <output data-testid="where">{l.pathname + l.search}</output>;
}

function renderIt() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <QuickAdd />
        <input aria-label="Some other box" />
        <Where />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const posts = () => sent.filter((s) => s.method === "POST");

beforeEach(() => setUp());

describe("Quick Add", () => {
  it("opens from the top-bar button with focus on Company", async () => {
    const user = userEvent.setup();
    renderIt();
    await user.click(screen.getByRole("button", { name: /Quick Add/ }));
    const dialog = screen.getByRole("dialog", { name: "Quick Add" });
    expect(within(dialog).getByLabelText(/Company/)).toHaveFocus();
  });

  it("needs a company and a job title, and sends nothing without them", async () => {
    const user = userEvent.setup();
    renderIt();
    await user.click(screen.getByRole("button", { name: /Quick Add/ }));
    await user.click(screen.getByRole("button", { name: "Add application" }));
    await user.type(screen.getByLabelText(/Company/), "Acme");
    await user.click(screen.getByRole("button", { name: "Add application" }));
    expect(posts()).toHaveLength(0);
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("adds with only a company and job title, as Applied, leaving the rest empty", async () => {
    const user = userEvent.setup();
    renderIt();
    await user.click(screen.getByRole("button", { name: /Quick Add/ }));
    await user.type(screen.getByLabelText(/Company/), "  Acme ");
    await user.type(screen.getByLabelText(/Job title/), "Backend Engineer");
    await user.click(screen.getByRole("button", { name: "Add application" }));
    await waitFor(() => expect(posts()).toHaveLength(1));
    expect(posts()[0]).toMatchObject({ path: "/api/applications" });
    expect(posts()[0].body).toEqual({
      company: "  Acme ",
      role: "Backend Engineer",
      status: "Applied",
      location: null,
      job_link: null,
      applied_on: null,
    });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.getByText("Added Acme, Backend Engineer.")).toBeInTheDocument();
  });

  it("sends the status and optional fields when they are filled in", async () => {
    const user = userEvent.setup();
    renderIt();
    await user.click(screen.getByRole("button", { name: /Quick Add/ }));
    await user.type(screen.getByLabelText(/Company/), "Acme");
    await user.type(screen.getByLabelText(/Job title/), "SDE");
    await user.selectOptions(screen.getByLabelText("Status"), "Wishlist");
    await user.type(screen.getByLabelText("Location"), "Pune");
    await user.type(screen.getByLabelText("Job link"), "https://example.com/j/1");
    await user.type(screen.getByLabelText("Applied on"), "2026-12-10");
    await user.click(screen.getByRole("button", { name: "Add application" }));
    await waitFor(() => expect(posts()).toHaveLength(1));
    expect(posts()[0].body).toMatchObject({
      status: "Wishlist",
      location: "Pune",
      job_link: "https://example.com/j/1",
      applied_on: "2026-12-10",
    });
  });

  it("says when the new application was flagged as a possible duplicate", async () => {
    reply = { ok: true, body: { id: "n2", company: "Contoso Pvt Ltd", role: "SDE", needs_review: true, review_reason: "Possible duplicate of Contoso, SDE" } };
    const user = userEvent.setup();
    renderIt();
    await user.click(screen.getByRole("button", { name: /Quick Add/ }));
    await user.type(screen.getByLabelText(/Company/), "Contoso Pvt Ltd");
    await user.type(screen.getByLabelText(/Job title/), "SDE");
    await user.click(screen.getByRole("button", { name: "Add application" }));
    expect(await screen.findByText(/Flagged for review: Possible duplicate of Contoso, SDE/)).toBeInTheDocument();
  });

  it("refuses a duplicate job link, names it and offers to open the existing one", async () => {
    reply = {
      ok: false,
      status: 409,
      body: { title: "Conflict", detail: "This job link is already in PrepPilot as Acme, SDE.", existing_application_id: "old1" },
    };
    const user = userEvent.setup();
    renderIt();
    await user.click(screen.getByRole("button", { name: /Quick Add/ }));
    await user.type(screen.getByLabelText(/Company/), "Acme");
    await user.type(screen.getByLabelText(/Job title/), "SDE");
    await user.click(screen.getByRole("button", { name: "Add application" }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("This job link is already in PrepPilot as Acme, SDE.");
    expect(alert).not.toHaveTextContent("Nothing was added");
    await user.click(within(alert).getByRole("button", { name: "Open it" }));
    expect(screen.getByTestId("where")).toHaveTextContent("/applications?app=old1");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("keeps what you typed and says nothing was added when the save is refused", async () => {
    reply = { ok: false, status: 422, body: { title: "Unprocessable Entity", detail: "company can't be empty." } };
    const user = userEvent.setup();
    renderIt();
    await user.click(screen.getByRole("button", { name: /Quick Add/ }));
    await user.type(screen.getByLabelText(/Company/), "Acme");
    await user.type(screen.getByLabelText(/Job title/), "SDE");
    await user.click(screen.getByRole("button", { name: "Add application" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("company can't be empty. Nothing was added.");
    expect(screen.getByLabelText(/Company/)).toHaveValue("Acme");
    expect(screen.getByRole("button", { name: "Add application" })).toBeEnabled();
  });

  it("closes with Esc and Cancel, and returns focus to the button", async () => {
    const user = userEvent.setup();
    renderIt();
    const button = screen.getByRole("button", { name: /Quick Add/ });
    await user.click(button);
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() => expect(button).toHaveFocus());
    await user.click(button);
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(posts()).toHaveLength(0);
  });

  it("keeps Tab inside the dialog", async () => {
    const user = userEvent.setup();
    renderIt();
    await user.click(screen.getByRole("button", { name: /Quick Add/ }));
    const add = screen.getByRole("button", { name: "Add application" });
    add.focus();
    await user.tab();
    expect(screen.getByLabelText(/Company/)).toHaveFocus();
    await user.tab({ shift: true });
    expect(add).toHaveFocus();
  });
});

describe("the N shortcut", () => {
  it("opens Quick Add", async () => {
    const user = userEvent.setup();
    renderIt();
    await user.keyboard("n");
    expect(screen.getByRole("dialog", { name: "Quick Add" })).toBeInTheDocument();
  });

  it("stays a letter while you type in a box", async () => {
    const user = userEvent.setup();
    renderIt();
    await user.click(screen.getByLabelText("Some other box"));
    await user.keyboard("n");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Some other box")).toHaveValue("n");
  });

  it("ignores Ctrl+N and Alt+N, which belong to the browser", async () => {
    const user = userEvent.setup();
    renderIt();
    await user.keyboard("{Control>}n{/Control}");
    await user.keyboard("{Alt>}n{/Alt}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("does nothing while another dialog is open", async () => {
    const user = userEvent.setup();
    renderIt();
    const other = document.createElement("div");
    other.setAttribute("aria-modal", "true");
    document.body.append(other);
    await user.keyboard("n");
    other.remove();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});
