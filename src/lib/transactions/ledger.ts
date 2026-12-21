// The ledger page's reads: one page of rows (or of possible pairs), its
// total, the Show strip's counts, the attention counts, and the names and
// accounts its filters and pickers offer. The types its client components
// render are here too.

import "server-only";

import type { AccountKind } from "@prisma/client";
import { cache } from "react";
import { kindOf } from "@/lib/accounts/accountDraft";
import { monthRangeFor } from "@/lib/budget/period";
import { sectionLabel } from "@/lib/categories/sections";
import { prisma } from "@/lib/prisma";
import type { FilterLookup } from "./activeFilters";
import { getTransferBreakdown } from "./breakdownLines";
import { spanOf } from "./categoryAmounts";
import { currentPairs } from "./currentPairs";
import {
  escapeLike,
  type LedgerFilters,
  ledgerWhere,
  narrowsRows,
  rowFiltersKey,
} from "./filters";
import type { CountedIn, LedgerUrlQuery } from "./ledgerUrl";
import { PAGE_SIZE, PAIRS_PER_PAGE } from "./pagination";
import type { PossiblePair } from "./possibleTransfers";
import {
  isPressedAlready,
  type QuickFilterCounts,
  type QuickFilterKey,
  withQuickFilterOn,
} from "./quickFilters";

export type LedgerTransaction = {
  id: string;
  date: string;
  amount: number;
  description: string;
  categoryId: string | null;
  // False while the category is an import's suggestion, not yet ticked.
  isCategoryConfirmed: boolean;
  // True while the category is an AI suggestion (ADR-005).
  isCategorySuggestedByAi: boolean;
  transferAccountId: string | null;
  accountId: string;
  accountName: string;
  note: string | null;
  // Kept CSV columns from import, keyed by header label.
  extra: Record<string, string> | null;
};

export type SortColumn =
  | "date"
  | "description"
  | "amount"
  | "account"
  | "category";
export type SortDir = "asc" | "desc";

export type LedgerQuery = LedgerFilters & {
  /** Rows to skip, or pairs under possibleTransfers. */
  offset?: number;
  /** Under possibleTransfers: list the pairs the user hid instead. */
  showHiddenPairs?: boolean;
  sortColumn?: SortColumn;
  sortDir?: SortDir;
};

// One pair in the possible-transfers view. Its two rows are in `items`, the
// money-out row first.
export type LedgerPair = PossiblePair & {
  outAccountName: string;
  inAccountName: string;
  isHidden: boolean;
};

export type LedgerPage = {
  items: LedgerTransaction[];
  // Total matching rows (all pages) for the same filters; pairs, when
  // `pairs` is set.
  total: number;
  // The possible-transfers view's pairs on this page; null in the ordinary
  // ledger.
  pairs: LedgerPair[] | null;
};

function serialize(tx: {
  id: string;
  date: Date;
  amount: { toString(): string };
  description: string;
  categoryId: string | null;
  isCategoryConfirmed: boolean;
  isCategorySuggestedByAi: boolean;
  transferAccountId: string | null;
  accountId: string;
  account: { name: string };
  note: string | null;
  extra: unknown;
}): LedgerTransaction {
  return {
    id: tx.id,
    date: tx.date.toISOString(),
    amount: Number(tx.amount),
    description: tx.description,
    categoryId: tx.categoryId,
    isCategoryConfirmed: tx.isCategoryConfirmed,
    isCategorySuggestedByAi: tx.isCategorySuggestedByAi,
    transferAccountId: tx.transferAccountId,
    accountId: tx.accountId,
    accountName: tx.account.name,
    note: tx.note,
    // `extra` is only ever written as a string→string object (see import).
    extra: (tx.extra as Record<string, string> | null) ?? null,
  };
}

// Maps a sortable column + direction to a Prisma orderBy, always tie-breaking
// on id so paging is stable. Offset paging is used (rather than keyset) because
// it composes cleanly with arbitrary column sorts and a text search.
function orderByFor(column: SortColumn, dir: SortDir) {
  switch (column) {
    case "amount":
      return [{ amount: dir }, { id: dir }];
    case "description":
      return [{ description: dir }, { id: dir }];
    case "account":
      return [{ account: { name: dir } }, { id: dir }];
    case "category":
      return [{ category: { label: dir } }, { id: dir }];
    default:
      return [{ date: dir }, { id: dir }];
  }
}

// One page of the ledger plus the total row count for the same filters, so
// the UI can render numbered pages. The predicate itself lives in ledgerWhere
// — a description search, the "uncategorized only" toggle, and the drawer's
// date / account / category / amount filters — leaving this function to paging
// and sorting. Both queries below share the one `where`, so the total can
// never describe a different set of rows than the page.
export async function getTransactionsPage(
  userId: string,
  query: LedgerQuery = {},
): Promise<LedgerPage> {
  if (query.possibleTransfers) return getPossibleTransfersPage(userId, query);

  const offset = query.offset ?? 0;
  const where = await rowsWhere(userId, query);

  const [rows, total] = await Promise.all([
    prisma.transaction.findMany({
      where,
      orderBy: orderByFor(query.sortColumn ?? "date", query.sortDir ?? "desc"),
      skip: offset,
      take: PAGE_SIZE,
      select: LEDGER_ROW,
    }),
    prisma.transaction.count({ where }),
  ]);

  return { items: rows.map(serialize), total, pairs: null };
}

// ledgerWhere with the lookups it cannot do itself resolved first.
async function rowsWhere(
  userId: string,
  filters: LedgerFilters,
  pairs?: readonly string[],
) {
  const search = filters.search?.trim();
  const [detail, counted] = await Promise.all([
    search ? detailMatchIds(userId, search) : [],
    filters.countedIn ? countedIds(userId, filters.countedIn) : [],
  ]);
  return ledgerWhere(userId, filters, { detail, counted, pairs });
}

/** The `total` getTransactionsPage would return for `query`: rows, or pairs
 *  under possibleTransfers. */
async function ledgerTotal(userId: string, query: LedgerQuery) {
  if (query.possibleTransfers)
    return (await visiblePairs(userId, query)).length;
  return prisma.transaction.count({ where: await rowsWhere(userId, query) });
}

/**
 * The Show strip's counts: per pill, the total the ledger would show with
 * that pill pressed and every other filter kept. Totalled by ledgerTotal, the
 * page's own code, so a count cannot describe other rows than pressing the
 * pill shows. Where pressing changes nothing (a lit pill) it is the page's own
 * `total`, passed in rather than counted twice. The one lit pill that differs
 * is Possible transfers in the hidden-pairs view: pressing it opens the pairs
 * to review, so it counts the unhidden pairs, not the hidden ones on screen.
 * Possible transfers is null with transfers off, as its pill is gone.
 */
export async function countQuickFilters(
  userId: string,
  query: LedgerUrlQuery,
  transfersEnabled: boolean,
  pageTotal: Promise<number>,
): Promise<QuickFilterCounts> {
  const pressed = (key: QuickFilterKey) =>
    isPressedAlready(key, query)
      ? pageTotal
      : ledgerTotal(userId, withQuickFilterOn(key, query));
  const [uncategorized, toCheck, possibleTransfers] = await Promise.all([
    pressed("uncategorized"),
    pressed("toCheck"),
    transfersEnabled ? pressed("possibleTransfers") : null,
  ]);
  return { uncategorized, toCheck, possibleTransfers };
}

const LEDGER_ROW = {
  id: true,
  date: true,
  amount: true,
  description: true,
  categoryId: true,
  isCategoryConfirmed: true,
  isCategorySuggestedByAi: true,
  transferAccountId: true,
  accountId: true,
  account: { select: { name: true } },
  note: true,
  extra: true,
} as const;
// One map per request (React `cache()`), so the pairs the view lists under a
// given set of filters are worked out once per render however many callers
// ask: the page, its total and the Show strip's counts.
const visiblePairsMemo = cache(
  () => new Map<string, Promise<PossiblePair[]>>(),
);

// The pairs the view lists under `query`'s other filters, in order.
function visiblePairs(
  userId: string,
  query: LedgerQuery,
): Promise<PossiblePair[]> {
  const hidden = Boolean(query.showHiddenPairs);
  const key = JSON.stringify([userId, hidden, rowFiltersKey(query)]);
  const memo = visiblePairsMemo();
  const known = memo.get(key);
  if (known) return known;
  const found = findVisiblePairs(userId, query, hidden);
  memo.set(key, found);
  return found;
}

async function findVisiblePairs(
  userId: string,
  query: LedgerQuery,
  hidden: boolean,
): Promise<PossiblePair[]> {
  const pairs = await currentPairs(userId, hidden);
  // With no row filter every pair shows: no need to ask which rows match.
  if (pairs.length === 0 || !narrowsRows(query)) return pairs;

  const matching = await prisma.transaction.findMany({
    where: await rowsWhere(
      userId,
      query,
      pairs.flatMap((pair) => [pair.outId, pair.inId]),
    ),
    select: { id: true },
  });
  const matched = new Set(matching.map((row) => row.id));
  return pairs.filter(
    (pair) => matched.has(pair.outId) || matched.has(pair.inId),
  );
}

// The possible-transfers view, one page of pairs. Pairing runs over every row
// the user has, never one page, so a pair is the same whichever page or
// filter it is seen through. The other filters then choose which pairs show:
// a pair shows when either of its rows matches them, and both rows always
// show — filtering by Current still shows the Savings side.
async function getPossibleTransfersPage(
  userId: string,
  query: LedgerQuery,
): Promise<LedgerPage> {
  const visible = await visiblePairs(userId, query);
  if (visible.length === 0) return { items: [], total: 0, pairs: [] };

  const offset = query.offset ?? 0;
  const onPage = visible.slice(offset, offset + PAIRS_PER_PAGE);
  const rows = await prisma.transaction.findMany({
    where: {
      userId,
      deletedAt: null,
      id: { in: onPage.flatMap((pair) => [pair.outId, pair.inId]) },
    },
    select: LEDGER_ROW,
  });
  const byId = new Map(rows.map((row) => [row.id, serialize(row)]));

  const items: LedgerTransaction[] = [];
  const pagePairs: LedgerPair[] = [];
  for (const pair of onPage) {
    const out = byId.get(pair.outId);
    const into = byId.get(pair.inId);
    // Deleted between the two reads: drop the pair rather than show half.
    if (!out || !into) continue;
    items.push(out, into);
    pagePairs.push({
      ...pair,
      outAccountName: out.accountName,
      inAccountName: into.accountName,
      isHidden: Boolean(query.showHiddenPairs),
    });
  }
  return { items, total: visible.length, pairs: pagePairs };
}

/**
 * Ids of the user's rows whose kept import columns (the Details panel, stored
 * in `extra` as {"Type": "Pot transfer", …}) have a value containing `search`.
 *
 * Values only, never the keys: the column names vary by bank, and searching
 * "type" must not match every row that kept a Type column. Prisma has no
 * filter for "any value of a JSON object contains", hence raw SQL — tagged
 * and parameterised, so the search text is never spliced into the query.
 */
const detailMatchIds = cache(async function detailMatchIds(
  userId: string,
  search: string,
): Promise<string[]> {
  const pattern = `%${escapeLike(search)}%`;
  const rows = await prisma.$queryRaw<{ id: string }[]>`
    SELECT t.id
    FROM "Transaction" t
    WHERE t."userId" = ${userId}::uuid
      AND t."deletedAt" IS NULL
      AND jsonb_typeof(t.extra) = 'object'
      AND EXISTS (
        SELECT 1 FROM jsonb_each_text(t.extra) AS detail(key, value)
        WHERE detail.value ILIKE ${pattern}
      )`;
  return rows.map((row) => row.id);
});

// The ids a budget transfer or debt payment Actual counted for one account and
// month — the rows its popover lists, so "Open in ledger" shows exactly those.
function countedIds(
  userId: string,
  { accountId, year, month }: CountedIn,
): Promise<string[]> {
  return countedIdsFor(userId, accountId, year, month);
}

const countedIdsFor = cache(async function countedIdsFor(
  userId: string,
  accountId: string,
  year: number,
  month: number,
): Promise<string[]> {
  const lines = await getTransferBreakdown(
    userId,
    accountId,
    spanOf(monthRangeFor(year, month)),
  );
  return lines.map((line) => line.id);
});

// Whether the user has no transactions at all, for the page's first message.
// Asked of the whole ledger, never of a page of it: a search or filter that
// matches nothing is not an empty ledger.
export async function isLedgerEmpty(userId: string): Promise<boolean> {
  const any = await prisma.transaction.findFirst({
    where: { userId, deletedAt: null },
    select: { id: true },
  });
  return any === null;
}

// Count of uncategorized transactions, for the "needs attention" nudge. A
// transfer (transferAccountId set) is resolved, not uncategorized.
export async function countUncategorized(userId: string): Promise<number> {
  return prisma.transaction.count({
    where: {
      userId,
      deletedAt: null,
      categoryId: null,
      transferAccountId: null,
    },
  });
}

// Count of categories an import pencilled in that the user has not ticked yet.
export async function countSuggested(userId: string): Promise<number> {
  return prisma.transaction.count({
    where: {
      userId,
      deletedAt: null,
      isCategoryConfirmed: false,
      categoryId: { not: null },
    },
  });
}

// Names for the accounts and category a ledger query filters on, archived and
// deleted ones included: a past budget month's "Open in ledger" can point at an
// account archived since, and its chip should still say which. Fenced on the
// user, and only the ids the query names.
export async function getFilterNames(
  userId: string,
  query: LedgerUrlQuery,
): Promise<FilterLookup> {
  const accountIds = [query.accountId, query.countedIn?.accountId].filter(
    (id): id is string => id !== null && id !== undefined,
  );
  const categoryId =
    query.category.kind === "category" ? query.category.categoryId : null;

  const [accounts, categories] = await Promise.all([
    accountIds.length > 0
      ? prisma.account.findMany({
          where: { userId, id: { in: accountIds } },
          select: { id: true, name: true },
        })
      : [],
    categoryId
      ? prisma.category.findMany({
          where: { userId, id: categoryId },
          select: { id: true, label: true, section: true },
        })
      : [],
  ]);
  return {
    accounts,
    categories: categories.map((c) => ({
      ...c,
      section: sectionLabel(c.section),
    })),
  };
}

// Active accounts for the ledger's transfer picker (id + name + kind, the
// latter derived from the account's type rather than read off the kind
// mirror column). Not filtered by kind — a plain current account is as valid
// a transfer target as any other asset — and not filtered by
// canImportTransactions either, so a mortgage you don't import statements
// from still shows up. CategoryCombobox partitions this same list into
// Transfers/Repayments by kind rather than re-querying it.
export async function getLedgerAccounts(
  userId: string,
): Promise<{ id: string; name: string; kind: AccountKind }[]> {
  const accounts = await prisma.account.findMany({
    where: { userId, deletedAt: null },
    orderBy: { name: "asc" },
    select: { id: true, name: true, type: true },
  });
  return accounts.map((a) => ({
    id: a.id,
    name: a.name,
    kind: kindOf(a.type),
  }));
}
