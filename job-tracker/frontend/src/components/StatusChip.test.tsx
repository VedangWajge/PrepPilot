import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { StatusChip, type StatusKind } from "./StatusChip";

const KINDS: StatusKind[] = ["good", "warning", "serious", "critical"];

describe("StatusChip", () => {
  it.each(KINDS)("shows a text label and a hidden icon for %s", (kind) => {
    const { container } = render(<StatusChip kind={kind} label={`Label ${kind}`} />);
    expect(screen.getByText(`Label ${kind}`)).toBeInTheDocument();
    const icon = container.querySelector("svg");
    expect(icon).toHaveAttribute("aria-hidden", "true");
    expect(icon?.querySelector("path")?.getAttribute("d")).toBeTruthy();
  });

  it("gives each kind its own icon shape, so colour is never the only cue", () => {
    const shapes = KINDS.map((kind) => {
      const { container, unmount } = render(<StatusChip kind={kind} label="x" />);
      const d = container.querySelector("path")?.getAttribute("d");
      unmount();
      return d;
    });
    expect(new Set(shapes).size).toBe(KINDS.length);
  });
});
