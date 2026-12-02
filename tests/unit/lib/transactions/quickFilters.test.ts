// The quick filters are one-click shortcuts to filters the drawer also holds.
// If they read their state from anywhere but the chips, a user could see a
// pill pressed while the chip row says the ledger is unfiltered.

import { draftFrom, paramsFrom } from "@/app/(app)/transactions/FilterDrawer";
import { activeFilters } from "@/lib/transactions/activeFilters";
import { parseLedgerSearchParams } from "@/lib/transactions/pagination";
import {
  QUICK_FILTERS,
  type QuickFilterCounts,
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

const COUNTS: QuickFilterCounts = {
  uncategorized: 12,
  toCheck: 15,
  possibleTransfers: 2,
};

describe("quickFilterViews", () => {
  test("an unfiltered ledger shows the three pills unpressed, with their counts", () => {
    expect(quickFilterViews(chipsFor({}), COUNTS)).toEqual([
      {
        key: "uncategorized",
        label: "Uncategorised",
        count: 12,
        countLabel: "12",
        isPressed: false,
      },
      {
        key: "toCheck",
        label: "To approve",
        count: 15,
        countLabel: "15",
        isPressed: false,
      },
      {
        key: "possibleTransfers",
        label: "Possible transfers",
        count: 2,
        countLabel: "2",
        isPressed: false,
      },
    ]);
  });

  test("each pill is pressed exactly when its own chip is showing", () => {
    const views = quickFilterViews(
      chipsFor({ check: "1", pairs: "1" }),
      COUNTS,
    );
    expect(views.map((v) => [v.key, v.isPressed])).toEqual([
      ["uncategorized", false],
      ["toCheck", true],
      ["possibleTransfers", true],
    ]);
  });

  // With transfers off the page has no pairs count to give, and the drawer
  // hides the toggle, so the pill goes too rather than reading 0.
  test("a pill with no count is not offered", () => {
    const views = quickFilterViews(chipsFor({}), {
      ...COUNTS,
      possibleTransfers: null,
    });
    expect(views.map((v) => v.key)).toEqual(["uncategorized", "toCheck"]);
  });

  test("the count is formatted once, with grouping, for both name and text", () => {
    const [view] = quickFilterViews(chipsFor({}), {
      ...COUNTS,
      uncategorized: 1234,
    });
    expect(view?.countLabel).toBe("1,234");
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

  test("unpressing Possible transfers also leaves the hidden-pairs view", () => {
    expect(
      quickFilterPatch(
        "possibleTransfers",
        chipsFor({ pairs: "1", hidden: "1" }),
      ),
    ).toEqual({ pairs: null, hidden: null, page: null });
  });
});

// Each pill must be the same state as its drawer checkbox: the drawer reads
// the pill's param as ticked, and writes it back unchanged on Apply.
describe.each(QUICK_FILTERS)(
  "the $label pill round-trips through the drawer",
  (filter) => {
    const query = parseLedgerSearchParams(filter.set);

    test("its param shows its own chip", () => {
      expect(chipsFor(filter.set).map((chip) => chip.key)).toEqual([
        filter.key,
      ]);
    });

    test("the drawer writes its param back unchanged", () => {
      expect(paramsFrom(draftFrom(query))).toMatchObject(filter.set);
    });

    test("its chip's clear removes every param it sets", () => {
      const [chip] = chipsFor(filter.set);
      expect(Object.keys(chip?.clear ?? {})).toEqual(
        expect.arrayContaining(Object.keys(filter.set)),
      );
    });
  },
);
