// One-click shortcuts to filters the drawer also holds, shown as the ledger's
// "Show" strip under the search. Each one is the drawer's own URL param, not a
// second copy of it: whether it is lit is read off the query itself, and
// pressing it again clears that param. A lit pill is the only sign the filter
// is on — it has no chip and is not in the Filters badge — so the pill and the
// drawer checkbox can never disagree.
//
// Adding a shortcut is one entry here plus its count from the server; the
// counts type makes that count required.

import type { LedgerUrlQuery } from "./pagination";

export const QUICK_FILTERS = [
  {
    key: "uncategorized",
    label: "Uncategorised",
    set: { uncat: "1" },
    clear: { uncat: null },
    isOn: (query: LedgerUrlQuery) => query.onlyUncategorized,
  },
  {
    key: "toCheck",
    label: "To approve",
    set: { check: "1" },
    clear: { check: null },
    isOn: (query: LedgerUrlQuery) => query.onlyToCheck,
  },
  {
    key: "possibleTransfers",
    label: "Possible transfers",
    set: { pairs: "1" },
    // Leaving the pairs view leaves its hidden-pairs view too.
    clear: { pairs: null, hidden: null },
    isOn: (query: LedgerUrlQuery) => query.possibleTransfers,
  },
] as const satisfies readonly {
  key: string;
  label: string;
  set: Record<string, string>;
  clear: Record<string, null>;
  isOn: (query: LedgerUrlQuery) => boolean;
}[];

export type QuickFilterKey = (typeof QUICK_FILTERS)[number]["key"];

/** The user's whole-ledger count per pill. `null` means the pill is not
 *  offered (Possible transfers with transfers off). */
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
