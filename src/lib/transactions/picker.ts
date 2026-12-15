/**
 * What the ledger's category picker lists, and in what order.
 *
 * The likely choices come first: the category this merchant was filed under
 * last time, then (on spending) the user's last few picks, then the groups in
 * the order the row's sign makes likely. Searching drops those shortcuts and
 * lists plain matches, each with its section, since a match can come from any
 * group. A shortcut or income option also carries its section when another
 * category has the same name. Rendering is the component's job; this decides
 * only the list.
 */
import { categoryNamer } from "@/lib/categories/naming";
import { EXPENSE_SECTIONS } from "@/lib/categories/sections";
import { shortDate } from "@/lib/date/humanDate";
import type { LedgerCategory } from "@/lib/transactions/categories";

export type PickerAccount = {
  id: string;
  name: string;
  kind: "ASSET" | "LIABILITY";
};

/**
 * The suggested category: the one a merchant was filed under most recently,
 * and when, or the one an AI suggestion pencilled onto the row (ADR-005).
 */
export type PickerHint =
  | { categoryId: string; lastFiled: string }
  | { categoryId: string; isSuggestedByAi: true };

export type PickerHints = {
  // Keyed by descriptionKey: the merchants on this page that have a history.
  suggestions: Record<string, PickerHint>;
  // Newest first: the categories of the user's latest confirmed rows.
  recentIds: string[];
};

export type PickerOption =
  | { kind: "clear"; key: string }
  | {
      kind: "category" | "account";
      key: string;
      id: string;
      label: string;
      meta?: string;
      isCurrent: boolean;
    };

export type PickerGroup = { heading: string | null; options: PickerOption[] };

export type PickerInput = {
  categories: LedgerCategory[];
  /** Transfer targets, the row's own account already left out; empty when transfers are off. */
  accounts: PickerAccount[];
  /** Money out of the account (a spending row) or into it. */
  direction: "out" | "in";
  query: string;
  value: string | null;
  transferAccountId: string | null;
  isClearable: boolean;
  suggestion: PickerHint | null;
  recentIds: string[];
  today: Date;
};

type GroupName =
  | "suggested"
  | "recent"
  | "expenses"
  | "moves"
  | "debts"
  | "income";

/**
 * The group order for each sign. Money in mirrors spending without Recent,
 * since the recent picks are nearly always spending; change it here.
 */
export const GROUP_ORDER: Record<PickerInput["direction"], GroupName[]> = {
  out: ["suggested", "recent", "expenses", "moves", "debts", "income"],
  in: ["suggested", "income", "moves", "debts", "expenses"],
};

/** How many recent picks the picker lists. */
export const RECENT_PICKS = 3;

/**
 * Whether the search names a category that does not exist yet. Only an exact
 * name (any case) rules Create out: "Gas" beside "Gas & electric" is still new.
 */
export function canCreateCategory(
  categories: LedgerCategory[],
  query: string,
): boolean {
  const name = query.trim().toLowerCase();
  if (!name) return false;
  return !categories.some((c) => c.label.toLowerCase() === name);
}

export function suggestionReason(lastFiled: string, today: Date): string {
  return `Filed here last time (${shortDate(lastFiled, today)})`;
}

const hintReason = (hint: PickerHint, today: Date): string =>
  "isSuggestedByAi" in hint
    ? "Suggested by AI"
    : suggestionReason(hint.lastFiled, today);

const byLabel = (a: LedgerCategory, b: LedgerCategory) =>
  a.label.localeCompare(b.label);
const byName = (a: PickerAccount, b: PickerAccount) =>
  a.name.localeCompare(b.name);

/** The picker's groups, in display order, with empty groups left out. */
export function pickerGroups(input: PickerInput): PickerGroup[] {
  const needle = input.query.trim().toLowerCase();
  const isSearching = needle.length > 0;
  const matches = (text: string) => text.toLowerCase().includes(needle);

  const categoryOption =
    (group: string, meta?: (c: LedgerCategory) => string | undefined) =>
    (c: LedgerCategory): PickerOption => ({
      kind: "category",
      key: `${group}:${c.id}`,
      id: c.id,
      label: c.label,
      meta: meta?.(c),
      isCurrent: c.id === input.value,
    });
  const nameOf = categoryNamer(input.categories);
  const isNameShared = (c: LedgerCategory) => nameOf(c) !== c.label;
  const sectionMeta = (c: LedgerCategory) =>
    isSearching || isNameShared(c) ? c.section : undefined;

  const live = input.categories.filter((c) => !isSearching || matches(c.label));
  const ofType = (type: LedgerCategory["type"]) =>
    live.filter((c) => c.type === type).sort(byLabel);
  const byId = new Map(input.categories.map((c) => [c.id, c]));

  const hint = input.suggestion;
  const suggested = hint ? byId.get(hint.categoryId) : undefined;

  const expenses = ofType("EXPENSE");
  const expenseGroups: PickerGroup[] = isSearching
    ? [
        {
          heading: "Expenses",
          options: expenses.map(categoryOption("expenses", sectionMeta)),
        },
      ]
    : EXPENSE_SECTIONS.map(({ label }) => ({
        heading: `Expenses · ${label}`,
        options: expenses
          .filter((c) => c.section === label)
          .map(categoryOption("expenses")),
      }));

  const accounts = input.accounts
    .filter((a) => !isSearching || matches(a.name))
    .sort(byName);
  const accountOption =
    (meta: string) =>
    (a: PickerAccount): PickerOption => ({
      kind: "account",
      key: `account:${a.id}`,
      id: a.id,
      label: a.name,
      meta: isSearching ? meta : undefined,
      isCurrent: a.id === input.transferAccountId,
    });
  const word = input.direction === "out" ? "to" : "from";

  const build: Record<GroupName, () => PickerGroup[]> = {
    suggested: () =>
      isSearching || !hint || !suggested
        ? []
        : [
            {
              heading: "Suggested",
              options: [
                categoryOption("suggested", (c) =>
                  [
                    ...(isNameShared(c) ? [c.section] : []),
                    hintReason(hint, input.today),
                  ].join(" · "),
                )(suggested),
              ],
            },
          ],
    recent: () => {
      if (isSearching) return [];
      const recent = input.recentIds
        .filter((id) => id !== suggested?.id)
        .flatMap((id) => byId.get(id) ?? [])
        .slice(0, RECENT_PICKS);
      return [
        {
          heading: "Recent",
          options: recent.map(categoryOption("recent", sectionMeta)),
        },
      ];
    },
    expenses: () => expenseGroups,
    moves: () => [
      {
        heading: `Move ${word} an account`,
        options: accounts
          .filter((a) => a.kind !== "LIABILITY")
          .map(accountOption(`transfer ${word}`)),
      },
    ],
    debts: () => [
      {
        heading: "Debt payments",
        options: accounts
          .filter((a) => a.kind === "LIABILITY")
          .map(accountOption("repay")),
      },
    ],
    income: () => [
      {
        heading: "Income",
        options: ofType("INCOME").map(categoryOption("income", sectionMeta)),
      },
    ],
  };

  const clear: PickerGroup[] =
    input.isClearable && !isSearching
      ? [{ heading: null, options: [{ kind: "clear", key: "clear" }] }]
      : [];

  return [
    ...clear,
    ...GROUP_ORDER[input.direction].flatMap((name) => build[name]()),
  ].filter((g) => g.options.length > 0);
}
