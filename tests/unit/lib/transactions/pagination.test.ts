import {
  PAGE_SIZE,
  PAIRS_PER_PAGE,
  pageCount,
  pageWindow,
} from "@/lib/transactions/pagination";

describe("pageCount", () => {
  test("rounds up and never returns zero", () => {
    expect(pageCount(0)).toBe(1);
    expect(pageCount(1)).toBe(1);
    expect(pageCount(PAGE_SIZE)).toBe(1);
    expect(pageCount(PAGE_SIZE + 1)).toBe(2);
    expect(pageCount(PAGE_SIZE * 4)).toBe(4);
  });

  test("counts pages of pairs by the pair page size", () => {
    expect(pageCount(PAIRS_PER_PAGE + 1, PAIRS_PER_PAGE)).toBe(2);
  });
});

describe("pageWindow", () => {
  test("short ranges render every page", () => {
    expect(pageWindow(1, 1)).toEqual([1]);
    expect(pageWindow(3, 7)).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  test("collapses long runs into gaps around the current page", () => {
    expect(pageWindow(6, 12)).toEqual([1, "gap", 5, 6, 7, "gap", 12]);
  });

  test("no gap at the edges when current is near them", () => {
    expect(pageWindow(1, 12)).toEqual([1, 2, "gap", 12]);
    expect(pageWindow(12, 12)).toEqual([1, "gap", 11, 12]);
  });

  test("a single-page gap renders the page itself, not an ellipsis", () => {
    // pages 1..8 with current 4 → 1 [2 gap would be exactly page 2] 3 4 5 ... 8
    expect(pageWindow(4, 8)).toEqual([1, 2, 3, 4, 5, "gap", 8]);
  });
});
