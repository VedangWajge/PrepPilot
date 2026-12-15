import { describe, expect, it } from "vitest";
import { contrast } from "./contrast";

describe("contrast", () => {
  it("matches the known extremes", () => {
    expect(contrast("#000000", "#ffffff")).toBeCloseTo(21, 5);
    expect(contrast("#ffffff", "#ffffff")).toBeCloseTo(1, 5);
  });
  it("is the same in either order", () => {
    expect(contrast("#3b5bdb", "#ffffff")).toBeCloseTo(contrast("#ffffff", "#3b5bdb"), 10);
  });
  it("matches the value the spec records for the critical colour against white", () => {
    expect(contrast("#ffffff", "#dc3c3d")).toBeCloseTo(4.41, 2);
  });
  it("rejects anything that is not #rrggbb", () => {
    expect(() => contrast("red", "#ffffff")).toThrow();
  });
});
