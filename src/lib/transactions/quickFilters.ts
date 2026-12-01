// One-click shortcuts to filters the drawer also holds, shown on the ledger's
// controls row. Each one is the drawer's own URL param, not a second copy of
// it: whether it is pressed is read off the active-filter chips, and pressing
// it again applies that chip's own `clear`. So the toggle, the chip, the
// Filters badge and the drawer checkbox can never disagree.
//
// Adding a shortcut is one entry here plus its count from the server.

import type { ActiveFilter } from "./activeFilters";

export const QUICK_FILTERS = [
  { key: "uncategorized", label: "Uncategorised", set: { uncat: "1" } },
] as const satisfies readonly {
  key: ActiveFilter["key"];
  label: string;
  set: Record<string, string>;
}[];

export type QuickFilterKey = (typeof QUICK_FILTERS)[number]["key"];

export type QuickFilterView = {
  key: QuickFilterKey;
  label: string;
  count: number;
  isPressed: boolean;
};

export function quickFilterViews(
  chips: ActiveFilter[],
  counts: Partial<Record<QuickFilterKey, number>>,
): QuickFilterView[] {
  return QUICK_FILTERS.map(({ key, label }) => ({
    key,
    label,
    count: counts[key] ?? 0,
    isPressed: chips.some((chip) => chip.key === key),
  }));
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
