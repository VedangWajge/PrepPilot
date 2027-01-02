import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { contrast } from "./lib/contrast";

// Read the file the build ships (Vitest turns CSS imports into empty strings). Run from the
// frontend folder, as `npm test` does.
const css = readFileSync(join(process.cwd(), "src", "tokens.css"), "utf-8");

/** Reads the custom properties out of the block that starts with `selector`. */
function block(selector: string): Record<string, string> {
  const start = css.indexOf(selector + " {");
  if (start < 0) throw new Error(`No block for ${selector}`);
  const end = css.indexOf("}", start);
  const vars: Record<string, string> = {};
  for (const m of css.slice(start, end).matchAll(/(--[a-z-]+):\s*([^;]+);/g)) vars[m[1]] = m[2].trim();
  return vars;
}

const light = block(":root");
const dark = block(':root[data-theme="dark"]');
const osDark = block(':root:not([data-theme="light"])');

// Spec 11.6: [foreground, background, needed ratio]. Text needs 4.5, graphics and focus rings 3.
const PAIRS: Array<[string, string, number]> = [
  ["--text", "--surface", 4.5],
  ["--text-muted", "--surface", 4.5],
  ["--text-muted", "--bg", 4.5],
  ["--accent", "--surface", 4.5],
  ["--accent", "--bg", 4.5],
  ["--text", "--sunken", 4.5],
  ["--text-muted", "--sunken", 4.5],
  ["--text", "--accent-soft", 4.5],
  ["--on-accent", "--accent", 4.5],
  ["--control-border", "--surface", 3],
  ["--control-border", "--bg", 3],
  ["--tone-blue-fg", "--tone-blue-bg", 4.5],
  ["--tone-violet-fg", "--tone-violet-bg", 4.5],
  ["--tone-green-fg", "--tone-green-bg", 4.5],
  ["--tone-red-fg", "--tone-red-bg", 4.5],
  ["--tone-grey-fg", "--tone-grey-bg", 4.5],
  ["--sidebar-text", "--sidebar", 4.5],
  ["--sidebar-muted", "--sidebar", 4.5],
  ["--sidebar-text", "--sidebar-hover", 4.5],
  ["--on-highlight", "--highlight", 4.5],
  ["--on-highlight", "--highlight-hover", 4.5],
  ["--highlight", "--sidebar", 3],
  ["--tile-total-fg", "--tile-total-bg", 4.5],
  ["--tile-due-fg", "--tile-due-bg", 4.5],
  ["--tile-coming-fg", "--tile-coming-bg", 4.5],
  ["--tile-review-fg", "--tile-review-bg", 4.5],
  ["--chart-bar", "--surface", 3],
  ["--stage-blue", "--surface", 3],
  ["--stage-violet", "--surface", 3],
  ["--stage-green", "--surface", 3],
  ["--stage-red", "--surface", 3],
  ["--stage-grey", "--surface", 3],
  ["--status-warning", "--surface", 3],
  ["--status-serious", "--surface", 3],
  ["--status-critical", "--surface", 3],
  ["--status-good", "--surface", 3],
];

describe.each([
  ["light", light],
  ["dark", dark],
])("%s tokens", (_name, tokens) => {
  it.each(PAIRS)("%s on %s reaches %f:1", (fg, bg, needed) => {
    expect(contrast(tokens[fg], tokens[bg])).toBeGreaterThanOrEqual(needed);
  });

  it("has every token the spec lists", () => {
    for (const name of ["--bg", "--surface", "--text", "--text-muted", "--border", "--accent", "--chart-bar"]) {
      expect(tokens[name], name).toBeTruthy();
    }
  });
});

describe("shared tokens", () => {
  it("set the font once, for both themes", () => {
    expect(light["--font"]).toContain("system-ui");
  });
});

describe("the two dark blocks", () => {
  it("hold the same values, so the OS setting and the manual choice look alike", () => {
    const strip = ({ ...rest }: Record<string, string>) => rest;
    expect(strip(osDark)).toEqual(strip(dark));
  });
});

describe("light-mode status colours", () => {
  it("are the darkened steps the pre-J3 review chose (#30)", () => {
    expect(light["--status-warning"]).toBe("#be8303");
    expect(light["--status-serious"]).toBe("#ed6625");
  });
});
