// One-click shortcuts to filters the drawer also holds, shown as the ledger's
// "Show" strip under the search. Each one is the drawer's own URL param, not a
// second copy of it: whether it is lit is read off the query itself, and
// pressing it again clears that param. A lit pill is the only sign the filter
// is on — it has no chip and is not in the Filters badge — so the pill and the
// drawer checkbox can never disagree.
//
// Each pill counts the rows pressing it would show: the current query with
// that one filter turned on (`turnOn`), totalled by the same code that totals
// the page (countQuickFilters in server.ts). The counts type makes a count
// required for every entry.

import type { LedgerUrlQuery } from "./pagination";

export const QUICK_FILTERS = [
  {
    key: "uncategorized",
    label: "Uncategorised",
    set: { uncat: "1" },
    clear: { uncat: null },
    turnOn: (query: LedgerUrlQuery) => ({ ...query, onlyUncategorized: true }),
    isOn: (query: LedgerUrlQuery) => query.onlyUncategorized,
  },
  {
    key: "toCheck",
    label: "To approve",
    set: { check: "1" },
    clear: { check: null },
    turnOn: (query: LedgerUrlQuery) => ({ ...query, onlyToCheck: true }),
    isOn: (query: LedgerUrlQuery) => query.onlyToCheck,
  },
  {
    key: "possibleTransfers",
    label: "Possible transfers",
    set: { pairs: "1" },
    // Leaving the pairs view leaves its hidden-pairs view too.
    clear: { pairs: null, hidden: null },
    // Pressing the pill opens the pairs to review, never the hidden ones.
    turnOn: (query: LedgerUrlQuery) => ({
      ...query,
      possibleTransfers: true,
      showHiddenPairs: false,
    }),
    isOn: (query: LedgerUrlQuery) => query.possibleTransfers,
  },
] as const satisfies readonly {
  key: string;
  label: string;
  set: Record<string, string>;
  clear: Record<string, null>;
  turnOn: (query: LedgerUrlQuery) => LedgerUrlQuery;
  isOn: (query: LedgerUrlQuery) => boolean;
}[];

export type QuickFilterKey = (typeof QUICK_FILTERS)[number]["key"];

/** Per pill, the total the ledger would show with that pill pressed and
 *  every other filter kept. `null` means the pill is not offered (Possible
 *  transfers with transfers off). */
export type QuickFilterCounts = Record<QuickFilterKey, number | null>;

export type QuickFilterView = {
  key: QuickFilterKey;
  label: string;
  count: number;
  /** The count as shown, formatted once so the pill's text and its
   *  accessible name cannot differ. */
  countLabel: string;
  isPressed: boolean;
};

export function quickFilterViews(
  query: LedgerUrlQuery,
  counts: QuickFilterCounts,
): QuickFilterView[] {
  return QUICK_FILTERS.flatMap(({ key, label, isOn }) => {
    const count = counts[key];
    if (count === null) return [];
    return [
      {
        key,
        label,
        count,
        countLabel: count.toLocaleString("en-GB"),
        isPressed: isOn(query),
      },
    ];
  });
}

/** The query with one quick filter pressed and every other filter kept. */
export function withQuickFilterOn(
  key: QuickFilterKey,
  query: LedgerUrlQuery,
): LedgerUrlQuery {
  const filter = QUICK_FILTERS.find((f) => f.key === key);
  return filter ? filter.turnOn(query) : query;
}

/** Whether pressing the pill leaves the query as it is, so its count is the
 *  page's own total. True for a lit pill, except Possible transfers in the
 *  hidden-pairs view, which pressing turns back to the pairs to review. */
export function isPressedAlready(
  key: QuickFilterKey,
  query: LedgerUrlQuery,
): boolean {
  return (
    JSON.stringify(withQuickFilterOn(key, query)) === JSON.stringify(query)
  );
}

/** The URL patch that flips a quick filter: its `clear` when lit, its `set`
 *  otherwise. Either way back to page one, as the drawer does. */
export function quickFilterPatch(
  key: QuickFilterKey,
  query: LedgerUrlQuery,
): Record<string, string | null> {
  const filter = QUICK_FILTERS.find((f) => f.key === key);
  if (!filter) return {};
  return { ...(filter.isOn(query) ? filter.clear : filter.set), page: null };
}
