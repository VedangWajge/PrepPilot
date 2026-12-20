import { describe, expect, it } from "vitest";
import { apiQuery, DEFAULT_SORT, hasFilters, nextSort, readFilters, sortState, writeFilters } from "./filters";

describe("filters in the address", () => {
  it("defaults to newest applied first with nothing filtered", () => {
    const f = readFilters(new URLSearchParams(""));
    expect(f).toEqual({ statuses: [], q: "", review: false, ghosted: false, sort: DEFAULT_SORT });
    expect(hasFilters(f)).toBe(false);
    expect(writeFilters(f).toString()).toBe("");
  });

  it("round-trips statuses, search, review and sort", () => {
    const f = readFilters(new URLSearchParams("status=Applied&status=Offer&q=acme&review=1&sort=company"));
    expect(f).toEqual({ statuses: ["Applied", "Offer"], q: "acme", review: true, ghosted: false, sort: "company" });
    expect(readFilters(writeFilters(f))).toEqual(f);
    expect(hasFilters(f)).toBe(true);
  });

  it("ignores statuses and sorts it does not know", () => {
    const f = readFilters(new URLSearchParams("status=Hired&status=Applied&sort=-salary"));
    expect(f.statuses).toEqual(["Applied"]);
    expect(f.sort).toBe(DEFAULT_SORT);
  });

  it("keeps a descending sort", () => {
    expect(readFilters(new URLSearchParams("sort=-company")).sort).toBe("-company");
  });
});

describe("the backend query", () => {
  it("asks for what the filters say", () => {
    const q = new URLSearchParams(
      apiQuery({ statuses: ["Applied", "Offer"], q: "a&b", review: true, ghosted: false, sort: "-company" }),
    );
    expect(q.getAll("status")).toEqual(["Applied", "Offer"]);
    expect(q.get("q")).toBe("a&b");
    expect(q.get("needs_review")).toBe("true");
    expect(q.get("sort")).toBe("-company");
    expect(q.get("limit")).toBe("1000");
    expect(q.has("exclude_status")).toBe(false); // picking statuses says what to show
  });

  it("leaves out what is not filtered", () => {
    const q = new URLSearchParams(apiQuery({ statuses: [], q: "", review: false, ghosted: true, sort: DEFAULT_SORT }));
    expect([...q.keys()].sort()).toEqual(["limit", "sort"]);
  });

  it("leaves Ghosted out by default, but not when asked for or when statuses are picked", () => {
    const base = { statuses: [], q: "", review: false, ghosted: false, sort: DEFAULT_SORT };
    expect(new URLSearchParams(apiQuery(base)).getAll("exclude_status")).toEqual(["Ghosted"]);
    expect(new URLSearchParams(apiQuery({ ...base, ghosted: true })).has("exclude_status")).toBe(false);
    expect(new URLSearchParams(apiQuery({ ...base, statuses: ["Ghosted"] })).has("exclude_status")).toBe(false);
  });

  it("keeps the Ghosted toggle in the address, and leaves it out when off", () => {
    expect(readFilters(new URLSearchParams("ghosted=1")).ghosted).toBe(true);
    expect(readFilters(new URLSearchParams("")).ghosted).toBe(false);
    expect(writeFilters(readFilters(new URLSearchParams("ghosted=1"))).toString()).toBe("ghosted=1");
  });
});

describe("sorting", () => {
  it("toggles ascending and descending on one column", () => {
    expect(nextSort("-applied_on", "company")).toBe("company");
    expect(nextSort("company", "company")).toBe("-company");
    expect(nextSort("-company", "company")).toBe("company");
  });
  it("reports the state for aria-sort", () => {
    expect(sortState("company", "company")).toBe("ascending");
    expect(sortState("-company", "company")).toBe("descending");
    expect(sortState("company", "role")).toBe("none");
  });
});
