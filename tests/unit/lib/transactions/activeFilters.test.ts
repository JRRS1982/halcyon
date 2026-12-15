const ACCOUNT = "11111111-1111-1111-1111-111111111111";
const CATEGORY = "22222222-2222-2222-2222-222222222222";

import { activeFilters } from "@/lib/transactions/activeFilters";
import { parseLedgerUrl } from "@/lib/transactions/ledgerUrl";

const LOOKUP = {
  accounts: [{ id: ACCOUNT, name: "Savings" }],
  categories: [{ id: CATEGORY, label: "Food", section: "Variable" }],
};

const chips = (params: Record<string, string>) =>
  activeFilters(parseLedgerUrl(params), LOOKUP);

describe("activeFilters", () => {
  // The harm: the chip says "Insurance" and the user reads the other one's rows.
  test("a category chip says its section when another category has its name", () => {
    const query = parseLedgerUrl({ cat: CATEGORY });
    const label = (categories: typeof LOOKUP.categories) =>
      activeFilters(query, { ...LOOKUP, categories })[0]?.label;

    expect(label(LOOKUP.categories)).toBe("Food");
    expect(
      label([
        ...LOOKUP.categories,
        { id: ACCOUNT, label: "Food", section: "Fixed" },
      ]),
    ).toBe("Food · Variable");
  });

  test("the budget's counted filter names the account and the month", () => {
    expect(chips({ counted: `${ACCOUNT}:2026-03` })).toEqual([
      {
        key: "counted",
        label: "Counted in budget: Savings · Mar 2026",
        clear: { countedIn: null },
      },
    ]);
  });

  test("a counted filter on a since-deleted account keeps its chip", () => {
    const gone = "33333333-3333-3333-3333-333333333333";
    expect(chips({ counted: `${gone}:2026-11` })[0]?.label).toBe(
      "Counted in budget: Unknown account · Nov 2026",
    );
  });

  test("an unfiltered ledger has nothing to show or clear", () => {
    expect(chips({})).toEqual([]);
  });

  test("the search box keeps its own control, so it is not a chip", () => {
    expect(chips({ q: "tesco" })).toEqual([]);
  });

  // Each of these has a lit Show pill of its own, so a chip for it would say
  // the same thing twice, and the badge would count it twice over.
  test.each([
    ["Uncategorised", { uncat: "1" }],
    ["To approve", { check: "1" }],
    ["Possible transfers", { pairs: "1" }],
  ])("%s shows as its lit pill, not a chip", (_label, params) => {
    expect(chips(params)).toEqual([]);
  });

  test("showing hidden pairs is its own chip", () => {
    expect(chips({ pairs: "1", hidden: "1" })).toEqual([
      {
        key: "hiddenPairs",
        label: "Hidden pairs",
        clear: { showHiddenPairs: false },
      },
    ]);
  });

  test("a closed date range reads as one chip", () => {
    expect(chips({ from: "2026-01-01", to: "2026-03-31" })).toEqual([
      {
        key: "date",
        label: "1 Jan – 31 Mar 2026",
        clear: { from: null, to: null },
      },
    ]);
  });

  test("an open-ended date range says which end is bounded", () => {
    expect(chips({ from: "2026-01-01" })[0]?.label).toBe("From 1 Jan 2026");
    expect(chips({ to: "2026-03-31" })[0]?.label).toBe("Until 31 Mar 2026");
  });

  test("an account chip shows the account's name", () => {
    expect(chips({ acct: ACCOUNT })).toEqual([
      { key: "account", label: "Savings", clear: { accountId: null } },
    ]);
  });

  test("a filter on something since deleted stays visible so it can be cleared", () => {
    // Losing the name must not lose the chip — an invisible filter that
    // silently hides rows is worse than an unhelpfully labelled one.
    expect(
      chips({ acct: "99999999-9999-9999-9999-999999999999" })[0]?.label,
    ).toBe("Unknown account");
    expect(
      chips({ cat: "99999999-9999-9999-9999-999999999999" })[0]?.label,
    ).toBe("Unknown category");
  });

  test("a category chip shows the category's label", () => {
    expect(chips({ cat: CATEGORY })).toEqual([
      { key: "category", label: "Food", clear: { category: { kind: "any" } } },
    ]);
  });

  test("the transfers filter reads as Transfers", () => {
    expect(chips({ cat: "transfers" })[0]?.label).toBe("Transfers");
  });

  test("amount chips describe whichever bounds are set", () => {
    expect(chips({ min: "10", max: "50" })[0]?.label).toBe(
      "Amount 10.00–50.00",
    );
    expect(chips({ min: "10" })[0]?.label).toBe("Amount 10.00+");
    expect(chips({ max: "50" })[0]?.label).toBe("Amount up to 50.00");
  });

  test("every filter gets its own chip, in drawer order", () => {
    const result = chips({
      uncat: "1",
      from: "2026-01-01",
      acct: ACCOUNT,
      cat: CATEGORY,
      min: "10",
    });
    expect(result.map((c) => c.key)).toEqual([
      "date",
      "account",
      "category",
      "amount",
    ]);
  });
});
