// The quick filters are one-click shortcuts to filters the drawer also holds.
// A lit pill is the only sign its filter is on (it has no chip), so if it read
// its state from anywhere but the URL, rows could be hidden with nothing lit.

import { activeFilters } from "@/lib/transactions/activeFilters";
import { changeFrom, draftFrom } from "@/lib/transactions/filterDraft";
import {
  DEFAULT_LEDGER_QUERY,
  ledgerHref,
  parseLedgerUrl,
  patchLedgerQuery,
} from "@/lib/transactions/ledgerUrl";
import {
  isPressedAlready,
  QUICK_FILTERS,
  type QuickFilterCounts,
  quickFilterChange,
  quickFilterViews,
  withQuickFilterOn,
} from "@/lib/transactions/quickFilters";

const ACCOUNT = "11111111-1111-1111-1111-111111111111";
const CATEGORY = "22222222-2222-2222-2222-222222222222";

const queryFor = (params: Record<string, string>) => parseLedgerUrl(params);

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

// What pressing a pill writes to the address bar.
describe("quickFilterChange", () => {
  const pressed = (
    key: Parameters<typeof quickFilterChange>[0],
    params: Record<string, string>,
  ) => {
    const query = queryFor(params);
    return ledgerHref(patchLedgerQuery(query, quickFilterChange(key, query)));
  };

  test("pressing it sets the drawer's own param and goes back to page one", () => {
    expect(pressed("uncategorized", { page: "3" })).toBe(
      "/transactions?uncat=1",
    );
  });

  test("pressing it again clears its own param and leaves the other filters", () => {
    expect(
      pressed("uncategorized", { uncat: "1", acct: ACCOUNT, cat: CATEGORY }),
    ).toBe(`/transactions?acct=${ACCOUNT}&cat=${CATEGORY}`);
  });

  test("unpressing Possible transfers also leaves the hidden-pairs view", () => {
    expect(pressed("possibleTransfers", { pairs: "1", hidden: "1" })).toBe(
      "/transactions",
    );
  });

  // Previously the patch was laid over the raw URL, so a stray ?hidden=1
  // survived and pressing the pill opened the hidden pairs, while the pill's
  // count promised the pairs to review.
  test("pressing Possible transfers opens the pairs to review, even over a stray hidden param", () => {
    expect(pressed("possibleTransfers", { hidden: "1" })).toBe(
      "/transactions?pairs=1",
    );
  });
});

// Each pill must be the same state as its drawer checkbox: the drawer reads
// the pill as ticked, and writes it back unchanged on Apply.
describe.each(QUICK_FILTERS)(
  "the $label pill round-trips through the drawer",
  (filter) => {
    const query = patchLedgerQuery(DEFAULT_LEDGER_QUERY, filter.on);

    // The lit pill is the only sign the filter is on, so it must light it,
    // and must not also add a chip to the badge's count.
    test("it lights its pill and adds no chip", () => {
      const views = quickFilterViews(query, COUNTS);
      expect(views.find((v) => v.key === filter.key)?.isPressed).toBe(true);
      expect(activeFilters(query, { accounts: [], categories: [] })).toEqual(
        [],
      );
    });

    test("the drawer writes it back unchanged", () => {
      expect(
        patchLedgerQuery(DEFAULT_LEDGER_QUERY, changeFrom(draftFrom(query))),
      ).toEqual(query);
    });

    test("its off undoes everything its on did", () => {
      expect(patchLedgerQuery(query, filter.off)).toEqual(DEFAULT_LEDGER_QUERY);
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

  test("each pill pressed is the query pressing it navigates to", () => {
    for (const { key } of QUICK_FILTERS) {
      const query = queryFor({ acct: ACCOUNT });
      expect(withQuickFilterOn(key, query)).toEqual(
        patchLedgerQuery(query, quickFilterChange(key, query)),
      );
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
