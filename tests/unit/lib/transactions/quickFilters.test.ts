// The quick filters are one-click shortcuts to filters the drawer also holds.
// A lit pill is the only sign its filter is on (it has no chip), so if it read
// its state from anywhere but the URL, rows could be hidden with nothing lit.

import { activeFilters } from "@/lib/transactions/activeFilters";
import { draftFrom, paramsFrom } from "@/lib/transactions/filterDraft";
import { parseLedgerSearchParams } from "@/lib/transactions/pagination";
import {
  isPressedAlready,
  QUICK_FILTERS,
  type QuickFilterCounts,
  quickFilterPatch,
  quickFilterViews,
  withQuickFilterOn,
} from "@/lib/transactions/quickFilters";

const ACCOUNT = "11111111-1111-1111-1111-111111111111";
const CATEGORY = "22222222-2222-2222-2222-222222222222";

const queryFor = (params: Record<string, string>) =>
  parseLedgerSearchParams(params);

const chipsFor = (params: Record<string, string>) =>
  activeFilters(queryFor(params), { accounts: [], categories: [] });

const COUNTS: QuickFilterCounts = {
  uncategorized: 12,
  toCheck: 15,
  possibleTransfers: 2,
};

describe("quickFilterViews", () => {
  test("an unfiltered ledger shows the three pills unpressed, with their counts", () => {
    expect(quickFilterViews(queryFor({}), COUNTS)).toEqual([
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

  test("each pill is lit exactly when its own param is set", () => {
    const views = quickFilterViews(
      queryFor({ check: "1", pairs: "1" }),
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
    const views = quickFilterViews(queryFor({}), {
      ...COUNTS,
      possibleTransfers: null,
    });
    expect(views.map((v) => v.key)).toEqual(["uncategorized", "toCheck"]);
  });

  test("the count is formatted once, with grouping, for both name and text", () => {
    const [view] = quickFilterViews(queryFor({}), {
      ...COUNTS,
      uncategorized: 1234,
    });
    expect(view?.countLabel).toBe("1,234");
  });
});

describe("quickFilterPatch", () => {
  test("pressing it sets the drawer's own param and goes back to page one", () => {
    expect(quickFilterPatch("uncategorized", queryFor({ page: "3" }))).toEqual({
      uncat: "1",
      page: null,
    });
  });

  test("pressing it again clears its own param and leaves the other filters", () => {
    expect(
      quickFilterPatch(
        "uncategorized",
        queryFor({ uncat: "1", acct: ACCOUNT, cat: CATEGORY }),
      ),
    ).toEqual({ uncat: null, page: null });
  });

  test("unpressing Possible transfers also leaves the hidden-pairs view", () => {
    expect(
      quickFilterPatch(
        "possibleTransfers",
        queryFor({ pairs: "1", hidden: "1" }),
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

    // The lit pill is the only sign the filter is on, so its param must
    // light it, and must not also add a chip to the badge's count.
    test("its param lights it and adds no chip", () => {
      const views = quickFilterViews(query, COUNTS);
      expect(views.find((v) => v.key === filter.key)?.isPressed).toBe(true);
      expect(chipsFor(filter.set)).toEqual([]);
    });

    test("the drawer writes its param back unchanged", () => {
      expect(paramsFrom(draftFrom(query))).toMatchObject(filter.set);
    });

    test("its clear removes every param it sets", () => {
      expect(Object.keys(filter.clear)).toEqual(
        expect.arrayContaining(Object.keys(filter.set)),
      );
    });
  },
);

// What a pill counts is the query it would make: if pressing dropped another
// filter, the count would promise rows the user then does not see.
describe("withQuickFilterOn", () => {
  test("presses one filter and keeps every other one, search and lit pills included", () => {
    const query = queryFor({ check: "1", acct: ACCOUNT, q: "tesco" });
    expect(withQuickFilterOn("uncategorized", query)).toEqual({
      ...query,
      onlyUncategorized: true,
    });
  });

  test("is the query itself for a pill already lit", () => {
    const query = queryFor({ uncat: "1", cat: CATEGORY });
    expect(withQuickFilterOn("uncategorized", query)).toEqual(query);
  });

  test("Possible transfers opens the pairs to review, not the hidden ones", () => {
    const query = queryFor({ pairs: "1", hidden: "1", acct: ACCOUNT });
    expect(withQuickFilterOn("possibleTransfers", query)).toEqual({
      ...query,
      showHiddenPairs: false,
    });
  });

  test("each pill pressed is the query its own URL patch makes", () => {
    for (const { key } of QUICK_FILTERS) {
      const query = queryFor({ acct: ACCOUNT });
      const params = Object.fromEntries(
        Object.entries({
          acct: ACCOUNT,
          ...quickFilterPatch(key, query),
        }).filter((entry): entry is [string, string] => entry[1] !== null),
      );
      expect(withQuickFilterOn(key, query)).toEqual(queryFor(params));
    }
  });
});

// A lit pill's count is the page's own total, so this must be true only when
// pressing the pill would show exactly the page: else the count is wrong.
describe("isPressedAlready", () => {
  test("a lit pill is pressed already; an unlit one is not", () => {
    const query = queryFor({ uncat: "1", acct: ACCOUNT });
    expect(isPressedAlready("uncategorized", query)).toBe(true);
    expect(isPressedAlready("toCheck", query)).toBe(false);
  });

  test("Possible transfers in the hidden-pairs view is not: pressing opens the pairs to review", () => {
    expect(
      isPressedAlready("possibleTransfers", queryFor({ pairs: "1" })),
    ).toBe(true);
    expect(
      isPressedAlready(
        "possibleTransfers",
        queryFor({ pairs: "1", hidden: "1" }),
      ),
    ).toBe(false);
  });
});
