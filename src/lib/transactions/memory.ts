/**
 * Categorisation memory: what category a description was given last time.
 *
 * Bank descriptions repeat month after month with only the reference digits
 * changing ("TESCO STORES 3421" → "TESCO STORES 2211"), so the user's own
 * history is the best classifier available. Nothing is stored — the memory is
 * rebuilt from recent categorised transactions at import time, so it is always
 * exactly what the ledger says and a re-categorisation is learned on the next
 * import automatically.
 */

import { type PickerHint, type PickerHints, RECENT_PICKS } from "./picker";

/**
 * How many recent categorised transactions the memory is built from. Two
 * thousand rows is years of personal-finance history; the cap only exists so
 * the import-time read can't grow without bound.
 */
export const MEMORY_WINDOW = 2000;

// A card payment's description is a fixed-width record: the merchant, then the
// town, then a three-letter country code, padded apart by runs of spaces
// ("PRET A MANGER          Bristol       GBR"). Only the first field names the
// merchant; the rest would make one shop in two towns look like two shops.
const CARD_FIELDS = /\s{2,}/;
const COUNTRY_CODE = /^[A-Z]{3}$/;

const merchantField = (description: string): string => {
  const fields = description.trim().split(CARD_FIELDS);
  const last = fields.at(-1) ?? "";
  return fields.length >= 2 && COUNTRY_CODE.test(last)
    ? (fields[0] ?? description)
    : description;
};

/**
 * Collapses a bank description to the part that identifies the merchant:
 * lowercase letters and single spaces, with digits, punctuation, reference
 * codes, and a card payment's town and country stripped. Descriptions with no
 * letters at all yield "" and are never matched.
 */
export function descriptionKey(description: string): string {
  return merchantField(description)
    .toLowerCase()
    .replace(/[^a-z]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export type CategorisedRow = {
  description: string;
  categoryId: string;
  // When the row was last saved: for a categorised row, when it was filed.
  filedAt: Date;
};

function latestFilings(history: CategorisedRow[]): Map<string, CategorisedRow> {
  const latest = new Map<string, CategorisedRow>();
  for (const row of history) {
    const key = descriptionKey(row.description);
    if (!key) continue;
    const current = latest.get(key);
    if (!current || row.filedAt > current.filedAt) latest.set(key, row);
  }
  return latest;
}

/**
 * description key → the categoryId it was most recently filed under. Last
 * filed wins, which is the same rule the user applies by hand: however they
 * filed it last is how they expect it filed this time, even when the row they
 * corrected is an older one.
 */
export function buildCategoryMemory(
  history: CategorisedRow[],
): Map<string, string> {
  const memory = new Map<string, string>();
  for (const [key, row] of latestFilings(history)) {
    memory.set(key, row.categoryId);
  }
  return memory;
}

/**
 * The same memory as {@link buildCategoryMemory}, for just the merchants
 * `keys` names, with the date of the filing it comes from so the picker can
 * say when that was.
 */
export function buildCategoryHints(
  history: CategorisedRow[],
  keys: Iterable<string>,
): Record<string, PickerHint> {
  const latest = latestFilings(history);
  const hints: Record<string, PickerHint> = {};
  for (const key of keys) {
    const row = latest.get(key);
    if (!row) continue;
    hints[key] = {
      categoryId: row.categoryId,
      lastFiled: row.filedAt.toISOString().slice(0, 10),
    };
  }
  return hints;
}

/** A categorised row as the history read returns it: with its transaction date and whether the user confirmed it. */
export type HistoryRow = CategorisedRow & {
  date: Date;
  isCategoryConfirmed: boolean;
};

/**
 * What the ledger's category picker offers first, from the same history the
 * memory reads: the latest category of each merchant in `descriptions`, and
 * the user's most recent picks. A pick is a confirmed row, newest by its
 * transaction date; a pencilled suggestion is not one. One more than the
 * picker lists, since it leaves out the suggested category.
 */
export function pickerHints(
  history: HistoryRow[],
  descriptions: string[],
): PickerHints {
  const confirmed = history
    .filter((row) => row.isCategoryConfirmed)
    .sort((a, b) => b.date.getTime() - a.date.getTime());
  return {
    suggestions: buildCategoryHints(history, descriptions.map(descriptionKey)),
    recentIds: [...new Set(confirmed.map((row) => row.categoryId))].slice(
      0,
      RECENT_PICKS + 1,
    ),
  };
}
