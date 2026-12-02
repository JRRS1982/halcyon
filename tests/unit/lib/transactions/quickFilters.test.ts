// The quick filters are one-click shortcuts to filters the drawer also holds.
// If they read their state from anywhere but the chips, a user could see the
// toggle pressed while the chip row says the ledger is unfiltered.

import { activeFilters } from "@/lib/transactions/activeFilters";
import { parseLedgerSearchParams } from "@/lib/transactions/pagination";
import {
  quickFilterPatch,
  quickFilterViews,
} from "@/lib/transactions/quickFilters";

const ACCOUNT = "11111111-1111-1111-1111-111111111111";
const CATEGORY = "22222222-2222-2222-2222-222222222222";

const chipsFor = (params: Record<string, string>) =>
  activeFilters(parseLedgerSearchParams(params), {
    accounts: [],
    categories: [],
  });

describe("quickFilterViews", () => {
  test("an unfiltered ledger shows Uncategorised unpressed, with its count", () => {
    expect(quickFilterViews(chipsFor({}), { uncategorized: 12 })).toEqual([
      {
        key: "uncategorized",
        label: "Uncategorised",
        count: 12,
        isPressed: false,
      },
    ]);
  });

  test("the toggle is pressed whenever the Uncategorised chip is showing", () => {
    const [view] = quickFilterViews(chipsFor({ uncat: "1" }), {
      uncategorized: 3,
    });
    expect(view?.isPressed).toBe(true);
  });

  test("a missing count reads as nothing left to do", () => {
    expect(quickFilterViews(chipsFor({}), {})[0]?.count).toBe(0);
  });
});

describe("quickFilterPatch", () => {
  test("pressing it sets the drawer's own param and goes back to page one", () => {
    expect(quickFilterPatch("uncategorized", chipsFor({ page: "3" }))).toEqual({
      uncat: "1",
      page: null,
    });
  });

  test("pressing it again clears exactly what removing the chip clears", () => {
    expect(
      quickFilterPatch(
        "uncategorized",
        chipsFor({ uncat: "1", acct: ACCOUNT, cat: CATEGORY }),
      ),
    ).toEqual({ uncat: null, page: null });
  });
});
