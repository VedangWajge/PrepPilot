import { describe, expect, it } from "vitest";
import { explainSyncProblem } from "./syncHelp";

describe("explainSyncProblem", () => {
  it("explains a sheet with the wrong columns", () => {
    expect(explainSyncProblem("The sync failed: Column B should be headed 'company' but is 'Name'. The columns may have moved; nothing was synced.")).toMatch(/Make a copy/);
    expect(explainSyncProblem("The Sheet returned no header row; nothing was synced.")).toMatch(/Make a copy/);
  });
  it("explains an empty sheet", () => {
    expect(explainSyncProblem("The Sheet returned no application rows, so nothing was changed.")).toMatch(/Gmail reader/);
  });
  it("explains a sheet it cannot find or open", () => {
    expect(explainSyncProblem('HttpError: <HttpError 404 when requesting ... returned "Requested entity was not found.">')).toMatch(/could not find/);
    expect(explainSyncProblem('HttpError: <HttpError 403 ... "The caller does not have permission">')).toMatch(/not allowed/);
  });
  it("explains the two missing steps", () => {
    expect(explainSyncProblem("Google isn't connected.")).toMatch(/step 1/);
    expect(explainSyncProblem("No Sheet has been set.")).toMatch(/step 3/);
  });
  it("shows anything else as it came", () => {
    expect(explainSyncProblem("Something odd happened.")).toBe("Something odd happened.");
  });
});
