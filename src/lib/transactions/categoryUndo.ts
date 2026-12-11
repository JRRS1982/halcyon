// The Undo after a category change in the ledger. A change remembers what
// each row held before and what it was set to; Undo hands both back to
// `restoreRows`, which puts a row back only while it still holds the change.

import type { RowTag, TaggedRow } from "@/lib/transactions/possibleTransfers";

/** One row a category change touched: what it held, and what it was given. */
export type RowChange = { id: string; before: RowTag; after: RowTag };

/** What choosing a category (or clearing one, with null) leaves on a row. */
export const categoryTag = (categoryId: string | null): RowTag => ({
  categoryId,
  transferAccountId: null,
  isCategoryConfirmed: true,
  isCategorySuggestedByAi: false,
});

/** What marking a row as a transfer to `accountId` leaves on it. */
export const transferTag = (accountId: string): RowTag => ({
  categoryId: null,
  transferAccountId: accountId,
  isCategoryConfirmed: true,
  isCategorySuggestedByAi: false,
});

// A row with no category has nothing to confirm, and restoreRows refuses an
// unconfirmed row without one, so it is remembered as confirmed.
const tagOf = (row: RowTag): RowTag => ({
  categoryId: row.categoryId,
  transferAccountId: row.transferAccountId,
  isCategoryConfirmed: row.isCategoryConfirmed || row.categoryId === null,
  isCategorySuggestedByAi:
    row.isCategorySuggestedByAi && row.categoryId !== null,
});

/** The undo record for giving every row `after`. */
export function recordChanges(rows: TaggedRow[], after: RowTag): RowChange[] {
  return rows.map((row) => ({ id: row.id, before: tagOf(row), after }));
}

/** What Undo puts back on screen: the rows the server restored. */
export function restoredTags(
  changes: RowChange[],
  restored: string[],
): TaggedRow[] {
  const back = new Set(restored);
  return changes
    .filter((change) => back.has(change.id))
    .map(({ id, before }) => ({ id, ...before }));
}

/** The corner message for a change: the row (or the count), then the result,
 *  and the accessible name of its Keep button, which says what it keeps. */
export function changeNotice(
  descriptions: string[],
  target: string,
): { lead: string; text: string; keepLabel: string } {
  const lead =
    descriptions.length === 1
      ? (descriptions[0] ?? "")
      : `${descriptions.length} rows`;
  return { lead, text: `→ ${target}`, keepLabel: `Keep ${lead} as ${target}` };
}

/** After Undo: the rows put back, and the ones changed since and so kept. */
export function undoNotice(restored: number, skipped: number): string {
  if (restored === 0)
    return `Nothing undone: the ${skipped === 1 ? "row was" : "rows were"} changed since.`;
  const back =
    restored === 1
      ? "Undone. The row is back as it was."
      : `Undone. ${restored} rows are back as they were.`;
  if (skipped === 0) return back;
  const kept =
    skipped === 1
      ? "1 row was changed since and kept its newer change."
      : `${skipped} rows were changed since and kept their newer change.`;
  return `${back} ${kept}`;
}

/**
 * The ledger's rows after the page re-renders, while rows changed in this view
 * are kept: they stay where they were even when the page stops listing them.
 * Listed rows take the page's fresh copy, and rows the page newly lists (moved
 * up as others left a filter) join at the end, so none is passed over. With
 * nothing kept, the page as it is.
 */
export function keepRows<T extends { id: string }>(
  prev: T[],
  page: T[],
  kept: Set<string>,
): T[] {
  if (kept.size === 0) return page;
  const fresh = new Map(page.map((row) => [row.id, row]));
  const stayed = prev.flatMap((row) => {
    const listed = fresh.get(row.id);
    if (listed) return [listed];
    return kept.has(row.id) ? [row] : [];
  });
  const onScreen = new Set(stayed.map((row) => row.id));
  return [...stayed, ...page.filter((row) => !onScreen.has(row.id))];
}
