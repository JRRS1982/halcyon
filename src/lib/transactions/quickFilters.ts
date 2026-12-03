// One-click shortcuts to filters the drawer also holds, shown as the ledger's
// "Show" strip under the search. Each one is the drawer's own URL param, not a
// second copy of it: whether it is pressed is read off the active-filter
// chips, and pressing it again applies that chip's own `clear`. So the pill,
// the chip, the Filters badge and the drawer checkbox can never disagree.
//
// Adding a shortcut is one entry here plus its count from the server; the
// counts type makes that count required.

import type { ActiveFilter } from "./activeFilters";

export const QUICK_FILTERS = [
  { key: "uncategorized", label: "Uncategorised", set: { uncat: "1" } },
  { key: "toCheck", label: "To approve", set: { check: "1" } },
  {
    key: "possibleTransfers",
    label: "Possible transfers",
    set: { pairs: "1" },
  },
] as const satisfies readonly {
  key: ActiveFilter["key"];
  label: string;
  set: Record<string, string>;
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
  chips: ActiveFilter[],
  counts: QuickFilterCounts,
): QuickFilterView[] {
  return QUICK_FILTERS.flatMap(({ key, label }) => {
    const count = counts[key];
    if (count === null) return [];
    return [
      {
        key,
        label,
        count,
        countLabel: count.toLocaleString("en-GB"),
        isPressed: chips.some((chip) => chip.key === key),
      },
    ];
  });
}

/** The URL patch that flips a quick filter: its chip's `clear` when pressed,
 *  its `set` otherwise. Either way back to page one, as the drawer does. */
export function quickFilterPatch(
  key: QuickFilterKey,
  chips: ActiveFilter[],
): Record<string, string | null> {
  const chip = chips.find((c) => c.key === key);
  if (chip) return { ...chip.clear, page: null };
  const filter = QUICK_FILTERS.find((f) => f.key === key);
  return { ...filter?.set, page: null };
}
