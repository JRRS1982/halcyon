// One-click shortcuts to filters the drawer also holds, shown as the ledger's
// "Show" strip under the search. Each one is the drawer's own query field, not
// a second copy of it: whether it is lit is read off the query itself, and
// pressing it again turns that field off (`off`). A lit pill is the only sign the filter
// is on — it has no chip and is not in the Filters badge — so the pill and the
// drawer checkbox can never disagree.
//
// Each pill counts the rows pressing it would show: the current query with
// that one filter turned on (`on`), totalled by the same code that totals
// the page (countQuickFilters in ledger.ts). The counts type makes a count
// required for every entry.

import type { LedgerChange, LedgerUrlQuery } from "./ledgerUrl";

export const QUICK_FILTERS = [
  {
    key: "uncategorized",
    label: "Uncategorised",
    on: { onlyUncategorized: true },
    off: { onlyUncategorized: false },
    isOn: (query: LedgerUrlQuery) => query.onlyUncategorized,
  },
  {
    key: "toCheck",
    label: "To approve",
    on: { onlyToCheck: true },
    off: { onlyToCheck: false },
    isOn: (query: LedgerUrlQuery) => query.onlyToCheck,
  },
  {
    key: "possibleTransfers",
    label: "Possible transfers",
    // Pressing the pill opens the pairs to review, never the hidden ones.
    on: { possibleTransfers: true, showHiddenPairs: false },
    // Leaving the pairs view leaves its hidden-pairs view too (the URL cannot
    // hold one without the other).
    off: { possibleTransfers: false },
    isOn: (query: LedgerUrlQuery) => query.possibleTransfers,
  },
] as const satisfies readonly {
  key: string;
  label: string;
  on: LedgerChange;
  off: LedgerChange;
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
  return filter ? { ...query, ...filter.on } : query;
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

/** The change that flips a quick filter: its `off` when lit, its `on`
 *  otherwise. */
export function quickFilterChange(
  key: QuickFilterKey,
  query: LedgerUrlQuery,
): LedgerChange {
  const filter = QUICK_FILTERS.find((f) => f.key === key);
  if (!filter) return {};
  return filter.isOn(query) ? filter.off : filter.on;
}
