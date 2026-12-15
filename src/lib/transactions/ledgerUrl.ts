// The ledger's whole query lives in the URL
// (?q=tesco&uncat=1&check=1&pairs=1&hidden=1&from=2026-01-01&to=2026-03-31
// &acct=…&cat=…&min=10&max=50&counted=…&sort=amount&dir=asc&page=2), so the
// server component renders exactly one page, and back/forward and shared links
// work. This module is the one place that reads that URL, writes it and
// changes it. Pure and client-safe: the page parses with it, the ledger's
// controls patch and serialise with it.
//
// A query is always one the URL can say. Reading drops what is malformed;
// writing leaves out every default, so two routes to the same ledger give the
// same link; a change is written and read back, so a patched query never holds
// what the URL would not.

import { formatYm, parseYm } from "@/lib/budget/period";
import type { SortColumn, SortDir } from "./ledger";

const SORT_COLUMNS: SortColumn[] = [
  "date",
  "description",
  "amount",
  "account",
  "category",
];

/** The longest search the URL carries; the rest of a longer one is dropped. */
export const MAX_SEARCH_LENGTH = 200;

// What the drawer's category picker resolves to. "transfers" is a sentinel
// rather than an id because a transfer row has no category at all — it keys on
// an account — so it cannot be expressed as one.
export type CategoryFilter =
  | { kind: "any" }
  | { kind: "transfers" }
  | { kind: "category"; categoryId: string };

// A budget row's account and month (0-indexed, as the budget's period helpers
// speak it). Reached only from the budget's "Open in ledger" link; it has no
// control in the drawer.
export type CountedIn = { accountId: string; year: number; month: number };

export type LedgerUrlQuery = {
  page: number;
  search: string;
  onlyUncategorized: boolean;
  /** Rows that still need the user: no category yet, or a pencilled one. */
  onlyToCheck: boolean;
  sortColumn: SortColumn;
  sortDir: SortDir;
  /** Inclusive YYYY-MM-DD bounds; already validated as real calendar dates. */
  from: string | null;
  to: string | null;
  accountId: string | null;
  category: CategoryFilter;
  /** Non-negative magnitudes — amounts match on absolute value, not sign. */
  amountMin: number | null;
  amountMax: number | null;
  /** The rows a budget transfer or debt payment Actual counted that month. */
  countedIn: CountedIn | null;
  /** Show rows that look like the two sides of an untagged transfer, in pairs. */
  possibleTransfers: boolean;
  /** Within possibleTransfers: the pairs the user hid, instead of the rest. */
  showHiddenPairs: boolean;
};

/** Some of a query's fields, to set. */
export type LedgerChange = Partial<LedgerUrlQuery>;

/** The ledger with nothing in its URL: every row, newest first, page one. */
export const DEFAULT_LEDGER_QUERY: Readonly<LedgerUrlQuery> = {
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
};

// Account and category ids are @db.Uuid columns, so anything else is not a
// filter that finds nothing — it is a Prisma error and a 500 on a page anyone
// can reach by editing the address bar. Shape-checked here, at the boundary,
// so a malformed id falls back to "no filter" like every other bad param.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const idOrNull = (raw: string | undefined): string | null =>
  raw && UUID.test(raw) ? raw : null;

// A YYYY-MM-DD date, kept as the string the URL and <input type="date"> both
// speak. Round-tripping through Date catches the impossible ones (2026-02-30)
// that the shape alone accepts.
export function isoDateOrNull(raw: string | undefined): string | null {
  if (!raw || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) return null;
  const parsed = new Date(`${raw}T00:00:00.000Z`);
  return Number.isNaN(parsed.getTime()) ||
    parsed.toISOString().slice(0, 10) !== raw
    ? null
    : raw;
}

// A non-negative, finite amount bound. Negative input is rejected rather than
// negated: amounts match on magnitude, so a negative bound has no meaning and
// quietly reinterpreting it would filter by something never asked for.
export function amountOrNull(raw: string | undefined): number | null {
  if (raw === undefined || raw.trim() === "") return null;
  const value = Number(raw);
  return Number.isFinite(value) && value >= 0 ? value : null;
}

export function categoryFilterFrom(raw: string | undefined): CategoryFilter {
  if (!raw) return { kind: "any" };
  if (raw === "transfers") return { kind: "transfers" };
  const categoryId = idOrNull(raw);
  return categoryId ? { kind: "category", categoryId } : { kind: "any" };
}

// Cut to length before trimming, so a search read back is the search written.
const searchFrom = (raw: string | undefined): string =>
  (raw ?? "").slice(0, MAX_SEARCH_LENGTH).trim();

// The `counted` param is one value, `<accountId>:<YYYY-MM>`, so its chip
// clears with one key.
const countedParam = ({ accountId, year, month }: CountedIn): string =>
  `${accountId}:${formatYm(year, month)}`;

function countedFrom(raw: string | undefined): CountedIn | null {
  const [rawAccount, rawYm, ...rest] = (raw ?? "").split(":");
  const accountId = idOrNull(rawAccount);
  const ym = rest.length === 0 ? parseYm(rawYm ?? "") : null;
  return accountId && ym ? { accountId, ...ym } : null;
}

const categoryParam = (category: CategoryFilter): string | null => {
  if (category.kind === "transfers") return "transfers";
  if (category.kind === "category") return category.categoryId;
  return null;
};

/** The route's searchParams as Next hands them over, or the browser's. */
export type LedgerUrlParams =
  | URLSearchParams
  | Record<string, string | string[] | undefined>;

const reader =
  (params: LedgerUrlParams) =>
  (key: string): string | undefined => {
    if (params instanceof URLSearchParams) return params.get(key) ?? undefined;
    const value = params[key];
    return Array.isArray(value) ? value[0] : value;
  };

/**
 * Reads the ledger's URL into a sanitized query. Unknown or malformed values
 * fall back to the defaults rather than erroring.
 */
export function parseLedgerUrl(params: LedgerUrlParams): LedgerUrlQuery {
  const get = reader(params);
  const rawPage = Number.parseInt(get("page") ?? "1", 10);
  const sort = get("sort");
  const dir = get("dir");
  const possibleTransfers = get("pairs") === "1";

  return {
    page: Number.isFinite(rawPage) && rawPage >= 1 ? rawPage : 1,
    search: searchFrom(get("q")),
    onlyUncategorized: get("uncat") === "1",
    onlyToCheck: get("check") === "1",
    sortColumn: SORT_COLUMNS.find((column) => column === sort) ?? "date",
    sortDir: dir === "asc" || dir === "desc" ? dir : "desc",
    from: isoDateOrNull(get("from")),
    to: isoDateOrNull(get("to")),
    accountId: idOrNull(get("acct")),
    category: categoryFilterFrom(get("cat")),
    amountMin: amountOrNull(get("min")),
    amountMax: amountOrNull(get("max")),
    countedIn: countedFrom(get("counted")),
    possibleTransfers,
    // The hidden pairs are a view of possible transfers, so they go with it.
    showHiddenPairs: possibleTransfers && get("hidden") === "1",
  };
}

/**
 * Writes a query as URL params in one fixed order, leaving out every value at
 * its default, so the unfiltered ledger is a bare /transactions.
 */
export function serialiseLedgerUrl(query: LedgerUrlQuery): URLSearchParams {
  const entries: [string, string | null][] = [
    ["q", query.search || null],
    ["uncat", query.onlyUncategorized ? "1" : null],
    ["check", query.onlyToCheck ? "1" : null],
    ["pairs", query.possibleTransfers ? "1" : null],
    ["hidden", query.possibleTransfers && query.showHiddenPairs ? "1" : null],
    ["from", query.from],
    ["to", query.to],
    ["acct", query.accountId],
    ["cat", categoryParam(query.category)],
    ["min", query.amountMin === null ? null : String(query.amountMin)],
    ["max", query.amountMax === null ? null : String(query.amountMax)],
    ["counted", query.countedIn ? countedParam(query.countedIn) : null],
    ["sort", query.sortColumn === "date" ? null : query.sortColumn],
    ["dir", query.sortDir === "desc" ? null : query.sortDir],
    ["page", query.page > 1 ? String(query.page) : null],
  ];
  return new URLSearchParams(
    entries.filter((entry): entry is [string, string] => entry[1] !== null),
  );
}

/**
 * How the rows look, as opposed to which rows: the Details pill, every row's
 * card open at once. It rides in the URL beside the query but is never part
 * of it, so pressing it changes no query and asks the server for nothing (and
 * the pairs view, which starts over whenever the query changes, keeps its
 * held rows).
 */
export type LedgerView = { isDetailsOpen: boolean };

export const DEFAULT_LEDGER_VIEW: Readonly<LedgerView> = {
  isDetailsOpen: false,
};

/** Reads the view from the ledger's URL. */
export function parseLedgerView(params: LedgerUrlParams): LedgerView {
  return { isDetailsOpen: reader(params)("details") === "1" };
}

/**
 * The ledger's address for a query, and the view to keep: a bare
 * /transactions when both are at their defaults. The view goes last.
 */
export function ledgerHref(
  query: LedgerUrlQuery,
  view: LedgerView = DEFAULT_LEDGER_VIEW,
): string {
  const params = serialiseLedgerUrl(query);
  if (view.isDetailsOpen) params.set("details", "1");
  const qs = params.toString();
  return qs ? `/transactions?${qs}` : "/transactions";
}

/**
 * The query with a change made: any change but turning the page starts again
 * from page one. Written and read back, so the result is the query the URL
 * will hold (a search trimmed, hidden pairs gone with the pairs view).
 */
export function patchLedgerQuery(
  query: LedgerUrlQuery,
  change: LedgerChange,
): LedgerUrlQuery {
  return parseLedgerUrl(
    serialiseLedgerUrl({ ...query, ...change, page: change.page ?? 1 }),
  );
}

/**
 * The order a click on a column head asks for: that column, largest or newest
 * first, and the other way round when it is already sorted so.
 */
export function sortChange(
  query: LedgerUrlQuery,
  column: SortColumn,
): Pick<LedgerUrlQuery, "sortColumn" | "sortDir"> {
  const isAlreadyDescending =
    query.sortColumn === column && query.sortDir === "desc";
  return { sortColumn: column, sortDir: isAlreadyDescending ? "asc" : "desc" };
}
