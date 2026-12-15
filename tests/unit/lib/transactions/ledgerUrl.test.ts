// The ledger's whole query lives in the URL, and ledgerUrl.ts is the one
// place that reads, writes and changes it. If it is wrong, a user sees rows
// they did not ask for, a shared or bookmarked link opens a different ledger
// from the one copied, or a click quietly drops a filter they had on.

import {
  DEFAULT_LEDGER_QUERY,
  type LedgerUrlQuery,
  ledgerHref,
  MAX_SEARCH_LENGTH,
  parseLedgerUrl,
  parseLedgerView,
  patchLedgerQuery,
  serialiseLedgerUrl,
  sortChange,
} from "@/lib/transactions/ledgerUrl";

const ACCOUNT = "11111111-1111-1111-1111-111111111111";
const CATEGORY = "22222222-2222-2222-2222-222222222222";

const query = (change: Partial<LedgerUrlQuery> = {}): LedgerUrlQuery => ({
  ...DEFAULT_LEDGER_QUERY,
  ...change,
});

const urlOf = (q: LedgerUrlQuery) => serialiseLedgerUrl(q).toString();

/** Every value the URL can hold for each field, besides its default. */
const VARIANTS: { [K in keyof LedgerUrlQuery]: LedgerUrlQuery[K][] } = {
  page: [2, 37],
  search: ["tesco", "coffee & cake", "50%_off", "x".repeat(MAX_SEARCH_LENGTH)],
  onlyUncategorized: [true],
  onlyToCheck: [true],
  sortColumn: ["description", "amount", "account", "category"],
  sortDir: ["asc"],
  from: ["2026-01-01", "2024-02-29"],
  to: ["2026-03-31"],
  accountId: [ACCOUNT],
  category: [{ kind: "transfers" }, { kind: "category", categoryId: CATEGORY }],
  amountMin: [0, 10, 12.34],
  amountMax: [50.5, 1_000_000],
  countedIn: [
    { accountId: ACCOUNT, year: 2026, month: 0 },
    { accountId: ACCOUNT, year: 2025, month: 11 },
  ],
  possibleTransfers: [true],
  // Only with possibleTransfers: the URL cannot say it without them.
  showHiddenPairs: [],
};

// Every field at every value on its own, then a deterministic spread of
// combinations, so a field that only breaks beside another still shows.
function sampleQueries(): LedgerUrlQuery[] {
  const singles = Object.entries(VARIANTS).flatMap(([field, values]) =>
    values.map((value) => query({ [field]: value })),
  );
  let seed = 7;
  const next = () => {
    seed = (seed * 48271) % 2147483647;
    return seed;
  };
  const mixes = Array.from({ length: 500 }, () => {
    const mixed: LedgerUrlQuery = { ...DEFAULT_LEDGER_QUERY };
    for (const [field, values] of Object.entries(VARIANTS)) {
      const pick = next() % (values.length + 1);
      if (pick < values.length) Object.assign(mixed, { [field]: values[pick] });
    }
    mixed.showHiddenPairs = mixed.possibleTransfers && next() % 2 === 0;
    return mixed;
  });
  return [
    query(),
    query({ possibleTransfers: true, showHiddenPairs: true }),
    ...singles,
    ...mixes,
  ];
}

describe("parseLedgerUrl", () => {
  // The budget's Open-in-ledger link for a transfer or debt payment row. A
  // malformed one must fall back to no filter, like every other bad param,
  // rather than reaching Prisma as a bad uuid and failing the page.
  describe("counted", () => {
    const ACCOUNT = "11111111-1111-1111-1111-111111111111";

    test("reads an account and a month", () => {
      expect(
        parseLedgerUrl({ counted: `${ACCOUNT}:2026-03` }).countedIn,
      ).toEqual({ accountId: ACCOUNT, year: 2026, month: 2 });
    });

    test.each([
      ["no month", ACCOUNT],
      ["a non-uuid account", "banana:2026-03"],
      ["an impossible month", `${ACCOUNT}:2026-13`],
      ["a malformed month", `${ACCOUNT}:2026-3`],
      ["a trailing segment", `${ACCOUNT}:2026-03:x`],
    ])("drops %s", (_, raw) => {
      expect(parseLedgerUrl({ counted: raw }).countedIn).toBeNull();
    });
  });

  test("defaults when no params are present", () => {
    expect(parseLedgerUrl({})).toEqual({
      page: 1,
      search: "",
      onlyUncategorized: false,
      onlyToCheck: false,
      sortColumn: "date",
      sortDir: "desc",
      from: null,
      to: null,
      accountId: null,
      category: { kind: "any" },
      amountMin: null,
      amountMax: null,
      countedIn: null,
      possibleTransfers: false,
      showHiddenPairs: false,
    });
  });

  test("parses a full query string", () => {
    expect(
      parseLedgerUrl({
        page: "3",
        q: "tesco",
        uncat: "1",
        check: "1",
        sort: "amount",
        dir: "asc",
        from: "2026-01-01",
        to: "2026-03-31",
        acct: "11111111-1111-1111-1111-111111111111",
        cat: "22222222-2222-2222-2222-222222222222",
        min: "10",
        max: "50.5",
        pairs: "1",
        hidden: "1",
      }),
    ).toEqual({
      page: 3,
      search: "tesco",
      onlyUncategorized: true,
      onlyToCheck: true,
      sortColumn: "amount",
      sortDir: "asc",
      from: "2026-01-01",
      to: "2026-03-31",
      accountId: "11111111-1111-1111-1111-111111111111",
      category: {
        kind: "category",
        categoryId: "22222222-2222-2222-2222-222222222222",
      },
      amountMin: 10,
      amountMax: 50.5,
      countedIn: null,
      possibleTransfers: true,
      showHiddenPairs: true,
    });
  });

  test("hidden pairs mean nothing without the possible-transfers filter", () => {
    // A stray ?hidden=1 must not narrow the ordinary ledger.
    expect(parseLedgerUrl({ hidden: "1" }).showHiddenPairs).toBe(false);
  });

  test("malformed values fall back to defaults", () => {
    const parsed = parseLedgerUrl({
      page: "banana",
      sort: "evil",
      dir: "sideways",
      uncat: "yes",
    });
    expect(parsed.page).toBe(1);
    expect(parsed.sortColumn).toBe("date");
    expect(parsed.sortDir).toBe("desc");
    expect(parsed.onlyUncategorized).toBe(false);
  });

  test("negative and zero pages clamp to 1; arrays take the first value", () => {
    expect(parseLedgerUrl({ page: "0" }).page).toBe(1);
    expect(parseLedgerUrl({ page: "-4" }).page).toBe(1);
    expect(parseLedgerUrl({ page: ["2", "9"] }).page).toBe(2);
  });

  test("over-long search input is truncated", () => {
    const parsed = parseLedgerUrl({ q: "x".repeat(500) });
    expect(parsed.search).toHaveLength(200);
  });

  test("only real calendar dates survive", () => {
    expect(parseLedgerUrl({ from: "2026-02-28" }).from).toBe("2026-02-28");
    expect(parseLedgerUrl({ from: "2026-02-30" }).from).toBeNull();
    expect(parseLedgerUrl({ from: "2026-13-01" }).from).toBeNull();
    expect(parseLedgerUrl({ to: "28/02/2026" }).to).toBeNull();
    expect(parseLedgerUrl({ to: "yesterday" }).to).toBeNull();
  });

  test("an out-of-order date range is kept as typed, not silently swapped", () => {
    const parsed = parseLedgerUrl({
      from: "2026-06-01",
      to: "2026-01-01",
    });
    expect(parsed.from).toBe("2026-06-01");
    expect(parsed.to).toBe("2026-01-01");
  });

  test("the transfers sentinel is distinct from a category id", () => {
    expect(parseLedgerUrl({ cat: "transfers" }).category).toEqual({
      kind: "transfers",
    });
    expect(
      parseLedgerUrl({ cat: "22222222-2222-2222-2222-222222222222" }).category,
    ).toEqual({
      kind: "category",
      categoryId: "22222222-2222-2222-2222-222222222222",
    });
    expect(parseLedgerUrl({ cat: "" }).category).toEqual({
      kind: "any",
    });
  });

  test("amount bounds reject non-numeric and negative input", () => {
    expect(parseLedgerUrl({ min: "0" }).amountMin).toBe(0);
    expect(parseLedgerUrl({ min: "12.34" }).amountMin).toBe(12.34);
    expect(parseLedgerUrl({ min: "banana" }).amountMin).toBeNull();
    // Amounts are matched on magnitude, so a negative bound is meaningless.
    expect(parseLedgerUrl({ max: "-5" }).amountMax).toBeNull();
    expect(parseLedgerUrl({ max: "Infinity" }).amountMax).toBeNull();
  });

  test("only uuid-shaped ids survive, since that is the column type", () => {
    // A non-uuid reaching Prisma is a 500, not an empty ledger, so the id is
    // shape-checked here rather than trusted downstream.
    expect(
      parseLedgerUrl({ acct: "11111111-1111-1111-1111-111111111111" })
        .accountId,
    ).toBe("11111111-1111-1111-1111-111111111111");
    expect(parseLedgerUrl({ acct: "no-such-account" }).accountId).toBeNull();
    expect(parseLedgerUrl({ acct: "x".repeat(200) }).accountId).toBeNull();
    expect(parseLedgerUrl({ cat: "'; drop table" }).category).toEqual({
      kind: "any",
    });
  });
});

describe("serialiseLedgerUrl", () => {
  test("the unfiltered ledger is a bare address", () => {
    expect(urlOf(query())).toBe("");
    expect(ledgerHref(query())).toBe("/transactions");
  });

  test("writes every field, in one fixed order", () => {
    expect(
      ledgerHref(
        query({
          page: 3,
          search: "tesco",
          onlyUncategorized: true,
          onlyToCheck: true,
          sortColumn: "amount",
          sortDir: "asc",
          from: "2026-01-01",
          to: "2026-03-31",
          accountId: ACCOUNT,
          category: { kind: "category", categoryId: CATEGORY },
          amountMin: 10,
          amountMax: 50.5,
          countedIn: { accountId: ACCOUNT, year: 2026, month: 2 },
          possibleTransfers: true,
          showHiddenPairs: true,
        }),
      ),
    ).toBe(
      "/transactions?q=tesco&uncat=1&check=1&pairs=1&hidden=1" +
        "&from=2026-01-01&to=2026-03-31" +
        `&acct=${ACCOUNT}&cat=${CATEGORY}&min=10&max=50.5` +
        `&counted=${ACCOUNT}%3A2026-03&sort=amount&dir=asc&page=3`,
    );
  });

  // Two routes to the same ledger must give the same link, or a shared link
  // carries noise nobody chose.
  test.each([
    ["page one", { page: 1 }],
    ["an empty search", { search: "" }],
    ["the date column", { sortColumn: "date" as const }],
    ["newest first", { sortDir: "desc" as const }],
    ["any category", { category: { kind: "any" as const } }],
  ])("leaves out %s, the default", (_, change) => {
    expect(urlOf(query(change))).toBe("");
  });

  // Previously `dir=desc` stayed beside a non-default column, so the same
  // order had two links.
  test("each sort param is left out at its own default", () => {
    expect(urlOf(query({ sortColumn: "amount" }))).toBe("sort=amount");
    expect(urlOf(query({ sortDir: "asc" }))).toBe("dir=asc");
  });

  test("writes the transfers sentinel for the transfers category", () => {
    expect(urlOf(query({ category: { kind: "transfers" } }))).toBe(
      "cat=transfers",
    );
  });

  test("never writes hidden pairs without the pairs view they belong to", () => {
    expect(urlOf(query({ showHiddenPairs: true }))).toBe("");
  });

  test("a zero amount bound is a bound, not a blank", () => {
    expect(urlOf(query({ amountMin: 0 }))).toBe("min=0");
  });
});

// If wrong, the Details pill (how the rows look) either vanishes from the
// address on the next filter or page, or leaks into the query and makes the
// server fetch the page again for a change only of looks.
describe("the view beside the query", () => {
  test("details=1 opens the Details view and changes no query", () => {
    const params = new URLSearchParams("check=1&details=1");
    expect(parseLedgerView(params)).toEqual({ isDetailsOpen: true });
    expect(parseLedgerUrl(params)).toEqual(
      parseLedgerUrl(new URLSearchParams("check=1")),
    );
  });

  test("anything but details=1 leaves it off", () => {
    expect(parseLedgerView(new URLSearchParams(""))).toEqual({
      isDetailsOpen: false,
    });
    expect(parseLedgerView({ details: "yes" })).toEqual({
      isDetailsOpen: false,
    });
  });

  test("the address keeps the view, after the query", () => {
    expect(
      ledgerHref(query({ onlyToCheck: true, page: 2 }), {
        isDetailsOpen: true,
      }),
    ).toBe("/transactions?check=1&page=2&details=1");
    expect(ledgerHref(query(), { isDetailsOpen: true })).toBe(
      "/transactions?details=1",
    );
    expect(ledgerHref(query(), { isDetailsOpen: false })).toBe("/transactions");
  });
});

describe("round trips", () => {
  // What the ledger writes must read back as the ledger it wrote: else a
  // click lands on a different set of rows than the one it asked for.
  test("parse(serialise(q)) is q, for every query the URL can say", () => {
    for (const q of sampleQueries()) {
      expect(parseLedgerUrl(serialiseLedgerUrl(q))).toEqual(q);
    }
  });

  test("serialise(parse(url)) is canonical: writing it again changes nothing", () => {
    for (const q of sampleQueries()) {
      const once = urlOf(parseLedgerUrl(serialiseLedgerUrl(q)));
      expect(once).toBe(urlOf(q));
      expect(urlOf(parseLedgerUrl(new URLSearchParams(once)))).toBe(once);
    }
  });

  test.each([
    ["params in any order", "page=2&q=tesco", "q=tesco&page=2"],
    ["a default written out", "sort=date&dir=desc&page=1", ""],
    ["a direction beside its default", "sort=amount&dir=desc", "sort=amount"],
    ["an unknown param", "q=tesco&utm_source=mail", "q=tesco"],
    ["a malformed id", `acct=banana&cat=${CATEGORY}`, `cat=${CATEGORY}`],
    ["a malformed date", "from=2026-02-30&to=2026-03-31", "to=2026-03-31"],
    ["a negative amount", "min=-5&max=50", "max=50"],
    ["an amount written longhand", "min=12.50&max=1e2", "min=12.5&max=100"],
    ["hidden pairs without the pairs view", "hidden=1&uncat=1", "uncat=1"],
    ["a flag set to anything but 1", "uncat=true&check=1", "check=1"],
    ["a search with spaces round it", "q=%20%20tesco%20", "q=tesco"],
    ["a repeated param", "acct=x&page=3&page=9", "page=3"],
  ])("cleans %s", (_, messy, clean) => {
    expect(urlOf(parseLedgerUrl(new URLSearchParams(messy)))).toBe(clean);
  });

  test("reads Next's searchParams record as it reads the browser's", () => {
    const record = { q: "tesco", page: ["2", "9"], pairs: "1", hidden: "1" };
    expect(parseLedgerUrl(record)).toEqual(
      parseLedgerUrl(
        new URLSearchParams("q=tesco&page=2&page=9&pairs=1&hidden=1"),
      ),
    );
  });
});

describe("patchLedgerQuery", () => {
  const onPage4 = query({
    page: 4,
    search: "tesco",
    accountId: ACCOUNT,
    amountMin: 10,
    sortColumn: "amount",
  });

  // A filter applied on page 4 of the old rows would open a page that may
  // not exist, or skip the first rows of the new ones.
  test.each<[string, Partial<LedgerUrlQuery>]>([
    ["a search", { search: "coffee" }],
    ["a filter", { onlyUncategorized: true }],
    ["a cleared filter", { accountId: null }],
    ["a sort", { sortDir: "asc" }],
    ["the pairs view", { possibleTransfers: true }],
  ])("%s starts again from page one", (_, change) => {
    expect(patchLedgerQuery(onPage4, change).page).toBe(1);
  });

  test("turning the page keeps every filter, search and sort", () => {
    expect(patchLedgerQuery(onPage4, { page: 5 })).toEqual({
      ...onPage4,
      page: 5,
    });
  });

  test("a change keeps every field it does not name", () => {
    expect(patchLedgerQuery(onPage4, { amountMax: 50 })).toEqual({
      ...onPage4,
      amountMax: 50,
      page: 1,
    });
  });

  test("a change can name its own page", () => {
    expect(patchLedgerQuery(onPage4, { onlyToCheck: true, page: 2 }).page).toBe(
      2,
    );
  });

  test("leaving the pairs view leaves its hidden pairs too", () => {
    const hidden = query({ possibleTransfers: true, showHiddenPairs: true });
    const left = patchLedgerQuery(hidden, { possibleTransfers: false });
    expect(left.showHiddenPairs).toBe(false);
    // Coming back opens the pairs to review, not the hidden ones.
    expect(
      patchLedgerQuery(left, { possibleTransfers: true }).showHiddenPairs,
    ).toBe(false);
  });

  // The search box sends what was typed; the query must be what the URL then
  // holds, or the box mistakes its own echo for a navigation.
  test("a search is trimmed and cut to the length the URL holds", () => {
    expect(patchLedgerQuery(query(), { search: "  tesco " }).search).toBe(
      "tesco",
    );
    expect(
      patchLedgerQuery(query(), { search: "x".repeat(250) }).search,
    ).toHaveLength(MAX_SEARCH_LENGTH);
  });

  test("a page before the first is the first", () => {
    expect(patchLedgerQuery(onPage4, { page: 0 }).page).toBe(1);
  });

  test("the result is always the query its own URL reads back as", () => {
    for (const q of sampleQueries()) {
      const patched = patchLedgerQuery(q, { search: " a " });
      expect(parseLedgerUrl(serialiseLedgerUrl(patched))).toEqual(patched);
    }
  });
});

describe("sortChange", () => {
  test("a new column sorts largest or newest first", () => {
    expect(sortChange(query(), "amount")).toEqual({
      sortColumn: "amount",
      sortDir: "desc",
    });
  });

  test("the sorted column, clicked again, turns round", () => {
    const byAmount = query({ sortColumn: "amount" });
    expect(sortChange(byAmount, "amount").sortDir).toBe("asc");
    const ascending = query({ sortColumn: "amount", sortDir: "asc" });
    expect(sortChange(ascending, "amount").sortDir).toBe("desc");
  });

  test("going back to newest first leaves no sort in the URL", () => {
    const oldestFirst = query({ sortDir: "asc", search: "tesco" });
    expect(
      ledgerHref(
        patchLedgerQuery(oldestFirst, sortChange(oldestFirst, "date")),
      ),
    ).toBe("/transactions?q=tesco");
  });
});
