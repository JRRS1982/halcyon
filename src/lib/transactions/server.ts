import "server-only";

import type { AccountKind } from "@prisma/client";
import { cache } from "react";
import { kindOf } from "@/lib/accounts/accountDraft";
import { monthRangeFor } from "@/lib/budget/period";
import { createCategoryWithinCap } from "@/lib/categories/createWithinCap";
import { categoryKey, cleanLabel } from "@/lib/categories/normalize";
import { sectionLabel } from "@/lib/categories/sections";
import { prisma } from "@/lib/prisma";
import type { FilterLookup } from "./activeFilters";
import {
  escapeLike,
  type LedgerFilters,
  ledgerWhere,
  narrowsRows,
  rowFiltersKey,
} from "./filters";
import { PAIR_WINDOW_DAYS } from "./import";
import { type HistoryRow, MEMORY_WINDOW } from "./memory";
import {
  type CountedIn,
  type LedgerUrlQuery,
  PAGE_SIZE,
  PAIRS_PER_PAGE,
} from "./pagination";
import {
  hiddenPairs,
  liveDismissals,
  type PairCandidate,
  type PossiblePair,
  pairKey,
  pairPossibleTransfers,
} from "./possibleTransfers";
import {
  isPressedAlready,
  type QuickFilterCounts,
  type QuickFilterKey,
  withQuickFilterOn,
} from "./quickFilters";
import {
  countedTransferLegs,
  type DatedTransferLeg,
  netTransfersByMonthAndAccount,
  netTransfersForAccounts,
} from "./transfers";

export type LedgerCategory = {
  id: string;
  label: string;
  type: "INCOME" | "EXPENSE";
  // Human label of the budget section the category sits in (e.g. "Variable").
  section: string;
};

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

// Returns the user's categories, lazily provisioning them from existing budget
// line items the first time (when none exist yet). This is the one-time
// backfill described in the spec: distinct (type, normalized-label) pairs across
// all BudgetItems become Category rows, and each item is linked to its
// category so budget actuals can later roll up by categoryId. Idempotent — once
// any category exists it's a plain read.
export async function getOrProvisionCategories(
  userId: string,
): Promise<LedgerCategory[]> {
  const existing = await prisma.category.findMany({
    // Categories are never transfers or repayments — those key on accounts,
    // not categories — so this excludes the widened ItemType members that
    // can never actually appear on a Category row.
    where: { userId, deletedAt: null, type: { in: ["INCOME", "EXPENSE"] } },
    orderBy: [{ type: "asc" }, { sortOrder: "asc" }, { label: "asc" }],
    select: {
      id: true,
      label: true,
      type: true,
      section: true,
    },
  });
  if (existing.length > 0) {
    return existing.flatMap((c) => {
      // The query's `where` already excludes anything but INCOME/EXPENSE,
      // but ItemType is shared with BudgetItem, so the
      // Prisma-generated type for `c.type` is still the full enum. This
      // narrows it back down without a cast; unreachable in practice.
      if (c.type !== "INCOME" && c.type !== "EXPENSE") return [];
      return [
        {
          id: c.id,
          label: c.label,
          type: c.type,
          section: sectionLabel(c.section),
        },
      ];
    });
  }

  const items = await prisma.budgetItem.findMany({
    // Categories are never transfers or repayments, so this backfill —
    // which mints a Category per distinct BudgetItem (type, label) pair —
    // only ever considers the item types a Category can actually hold.
    where: {
      period: { userId },
      deletedAt: null,
      type: { in: ["INCOME", "EXPENSE"] },
    },
    select: {
      id: true,
      type: true,
      section: true,
      label: true,
    },
  });

  type Group = {
    type: "INCOME" | "EXPENSE";
    section: NonNullable<(typeof items)[number]["section"]>;
    label: string;
    itemIds: string[];
  };
  const groups = new Map<string, Group>();
  for (const item of items) {
    if (!item.label.trim()) continue;
    // Narrows the same way as the `existing` query above: the `where`
    // filter already excludes anything but INCOME/EXPENSE, but the
    // Prisma-generated type for `item.type` is still the full ItemType.
    if (item.type !== "INCOME" && item.type !== "EXPENSE") continue;
    // The DB check constraint (BudgetItem_section_matches_type) guarantees
    // an INCOME/EXPENSE row always carries a section; null here would be
    // corrupt data, not a case to silently seed a category for.
    if (item.section === null) continue;
    const key = `${item.type}::${categoryKey(item.label)}`;
    const group = groups.get(key) ?? {
      type: item.type,
      section: item.section,
      label: cleanLabel(item.label),
      itemIds: [],
    };
    group.itemIds.push(item.id);
    groups.set(key, group);
  }

  const groupList = Array.from(groups.values());

  const created: LedgerCategory[] = [];
  for (const [i, group] of groupList.entries()) {
    const category = await createCategoryWithinCap(prisma.category, {
      userId,
      type: group.type,
      section: group.section,
      label: group.label,
      sortOrder: i,
    });
    await prisma.budgetItem.updateMany({
      where: { id: { in: group.itemIds } },
      data: { categoryId: category.id },
    });
    created.push({
      id: category.id,
      label: category.label,
      // group.type (not category.type): the value we asked Prisma to write
      // is already narrowed to "INCOME" | "EXPENSE"; category.type comes
      // back typed as the full ItemType because that's the Category
      // model's column type, regardless of what was written.
      type: group.type,
      section: sectionLabel(group.section),
    });
  }

  created.sort(
    (a, b) => a.type.localeCompare(b.type) || a.label.localeCompare(b.label),
  );
  return created;
}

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

const isoDay = (date: Date): string => date.toISOString().slice(0, 10);

// Every possible pair of the user's: the ones they have not hidden, or with
// `hidden`, only the ones they have. A self-join over the whole ledger, and
// one render asks twice (the Show strip's count, then the ?pairs=1 view), so
// `cache()` makes it one query per request. Never across requests: a write
// is seen on the next render.
const currentPairs = cache(async (userId: string, hidden: boolean) => {
  const [candidates, dismissals] = await Promise.all([
    possibleTransferCandidates(userId),
    prisma.dismissedTransferPair.findMany({ where: { userId } }),
  ]);
  const live = liveDismissals(
    candidates,
    dismissals.map((d) => ({
      ...d,
      firstAmount: Number(d.firstAmount),
      secondAmount: Number(d.secondAmount),
      firstDate: isoDay(d.firstDate),
      secondDate: isoDay(d.secondDate),
    })),
  );
  return hidden
    ? hiddenPairs(candidates, live)
    : pairPossibleTransfers(
        candidates,
        new Set(live.map((d) => pairKey(d.firstId, d.secondId))),
      );
});

/** Ids of both rows of every possible pair the user has not hidden. */
export async function possibleTransferIds(
  userId: string,
): Promise<Set<string>> {
  const pairs = await currentPairs(userId, false);
  return new Set(pairs.flatMap((pair) => [pair.outId, pair.inId]));
}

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
 * Every live row of the user's that has a possible opposite: same size,
 * opposite sign, another account, within PAIR_WINDOW_DAYS. A superset the pure
 * pairing then decides over. Fenced on the user (ADR-002). Rows in an archived
 * account are left out: nothing can be tagged as a transfer to one.
 *
 * The join is on integer pence, not on `amount`: Postgres hashes a numeric
 * without its sign, so joining `amount = -amount` put every -£10 row in the
 * same hash bucket as every +£10 one and took 1.3-3s on 50k rows; on pence it
 * takes ~40ms, with no index.
 */
export async function possibleTransferCandidates(
  userId: string,
): Promise<PairCandidate[]> {
  const rows = await prisma.$queryRaw<
    {
      outId: string;
      outDate: Date;
      outAmount: { toString(): string };
      outAccountId: string;
      outTransferAccountId: string | null;
      inId: string;
      inDate: Date;
      inAmount: { toString(): string };
      inAccountId: string;
      inTransferAccountId: string | null;
    }[]
  >`
    SELECT o.id AS "outId", o.date AS "outDate", o.amount AS "outAmount",
           o."accountId" AS "outAccountId",
           o."transferAccountId" AS "outTransferAccountId",
           i.id AS "inId", i.date AS "inDate", i.amount AS "inAmount",
           i."accountId" AS "inAccountId",
           i."transferAccountId" AS "inTransferAccountId"
    FROM "Transaction" o
    JOIN "Account" oa ON oa.id = o."accountId" AND oa."deletedAt" IS NULL
    JOIN "Transaction" i
      ON i."userId" = o."userId"
     AND (i.amount * 100)::bigint = -(o.amount * 100)::bigint
     AND i."accountId" <> o."accountId"
     AND i.date BETWEEN o.date - ${PAIR_WINDOW_DAYS}::int
                    AND o.date + ${PAIR_WINDOW_DAYS}::int
    JOIN "Account" ia ON ia.id = i."accountId" AND ia."deletedAt" IS NULL
    WHERE o."userId" = ${userId}::uuid
      AND o."deletedAt" IS NULL
      AND i."deletedAt" IS NULL
      AND o.amount < 0
      AND i.amount > 0`;

  const byId = new Map<string, PairCandidate>();
  for (const row of rows) {
    byId.set(row.outId, {
      id: row.outId,
      date: isoDay(row.outDate),
      amount: Number(row.outAmount),
      accountId: row.outAccountId,
      transferAccountId: row.outTransferAccountId,
    });
    byId.set(row.inId, {
      id: row.inId,
      date: isoDay(row.inDate),
      amount: Number(row.inAmount),
      accountId: row.inAccountId,
      transferAccountId: row.inTransferAccountId,
    });
  }
  return [...byId.values()];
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
  const { startDate, endDate } = monthRangeFor(year, month);
  const lines = await getTransferBreakdown(
    userId,
    accountId,
    startDate,
    endDate,
  );
  return lines.map((line) => line.id);
});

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

// The transactions a category-keyed budget Actual is made of. Shared by the
// sheet's figure and the popover's list, so the two read the same rows.
function categoryActualWhere(
  userId: string,
  categoryIds: string[],
  start: Date,
  end: Date,
) {
  return {
    userId,
    deletedAt: null,
    categoryId: { in: categoryIds },
    date: { gte: start, lte: end },
  };
}

// Signed transaction amounts per category in a date range, for overlaying
// computed actuals onto budget rows (via netActual). Categories with no
// transactions are simply absent from the map.
export async function getAmountsByCategory(
  userId: string,
  categoryIds: string[],
  start: Date,
  end: Date,
): Promise<Map<string, number[]>> {
  const amounts = new Map<string, number[]>();
  if (categoryIds.length === 0) return amounts;

  const txns = await prisma.transaction.findMany({
    where: categoryActualWhere(userId, categoryIds, start, end),
    select: { categoryId: true, amount: true },
  });
  for (const tx of txns) {
    if (!tx.categoryId) continue;
    const arr = amounts.get(tx.categoryId) ?? [];
    arr.push(Number(tx.amount));
    amounts.set(tx.categoryId, arr);
  }
  return amounts;
}

// Every transfer-tagged transaction in the period as a signed leg: its owning
// account, its counterparty, and the amount. Fenced on userId — per ADR-002
// the server Prisma role bypasses RLS, so this filter is the boundary. Shared
// by both transfer readers so their fencing can never drift apart.
type StoredTransferLeg = DatedTransferLeg & { id: string; description: string };

async function transferLegs(
  userId: string,
  start: Date,
  end: Date,
): Promise<StoredTransferLeg[]> {
  const rows = await prisma.transaction.findMany({
    where: {
      userId,
      deletedAt: null,
      transferAccountId: { not: null },
      date: { gte: start, lte: end },
    },
    select: {
      id: true,
      amount: true,
      date: true,
      description: true,
      account: { select: { id: true, name: true } },
      transferAccount: { select: { id: true, name: true } },
    },
    orderBy: [{ date: "asc" }, { id: "asc" }],
  });

  return rows.flatMap((r) =>
    r.transferAccount
      ? [
          {
            id: r.id,
            description: r.description,
            accountId: r.account.id,
            accountName: r.account.name,
            counterpartyId: r.transferAccount.id,
            counterpartyName: r.transferAccount.name,
            amount: Number(r.amount),
            date: r.date,
          },
        ]
      : [],
  );
}

// Net transfer flow per account for a period, signed relative to each account.
// One query, and netTransfersForAccounts decides which source counts.
export async function getTransferFlowByAccount(
  userId: string,
  start: Date,
  end: Date,
): Promise<Map<string, number>> {
  const legs = await transferLegs(userId, start, end);

  // Both arguments are the same legs: a leg is "owned" by its own account and
  // "points at" its counterparty. The pure function picks one source per
  // counterparty pair, so passing the whole set to both is correct, not
  // double-counting.
  return netTransfersForAccounts(legs, legs);
}

// The same flow bucketed by (UTC month, account), for a window spanning more
// than one month — the dashboard's twelve. One query for the whole window, the
// account-keyed mirror of getAmountsByCategory's month-bucketed form; look a
// row up with monthAccountKey(period.startDate, item.accountId).
export async function getTransferFlowByMonthAndAccount(
  userId: string,
  start: Date,
  end: Date,
): Promise<Map<string, number>> {
  return netTransfersByMonthAndAccount(await transferLegs(userId, start, end));
}

// One transaction as a budget Actual's breakdown lists it. `amount` is signed
// the way the row reads it: as stored for a category row, from the row's
// account for a transfer or debt payment. `recordedOn` names the other account
// when the row counted a leg recorded on that account's side.
export type BreakdownLine = {
  id: string;
  date: string;
  accountName: string;
  description: string;
  amount: number;
  isPencilled: boolean;
  recordedOn: string | null;
};

// The transactions a category row's Actual sums, oldest first.
export async function getCategoryBreakdown(
  userId: string,
  categoryId: string,
  start: Date,
  end: Date,
): Promise<BreakdownLine[]> {
  const rows = await prisma.transaction.findMany({
    where: categoryActualWhere(userId, [categoryId], start, end),
    orderBy: [{ date: "asc" }, { id: "asc" }],
    select: {
      id: true,
      date: true,
      amount: true,
      description: true,
      isCategoryConfirmed: true,
      account: { select: { name: true } },
    },
  });
  return rows.map((r) => ({
    id: r.id,
    date: r.date.toISOString(),
    accountName: r.account.name,
    description: r.description,
    amount: Number(r.amount),
    isPencilled: !r.isCategoryConfirmed,
    recordedOn: null,
  }));
}

// The transfer legs an account's Actual counted in a period, oldest first:
// the same legs, through the same source rule, as getTransferFlowByAccount.
export async function getTransferBreakdown(
  userId: string,
  accountId: string,
  start: Date,
  end: Date,
): Promise<BreakdownLine[]> {
  const legs = await transferLegs(userId, start, end);
  const counted = countedTransferLegs(legs, legs).get(accountId) ?? [];
  return counted.map(({ leg, amount, isOtherSide }) => ({
    id: leg.id,
    date: leg.date.toISOString(),
    accountName: leg.accountName,
    description: leg.description,
    amount,
    isPencilled: false,
    recordedOn: isOtherSide ? leg.accountName : null,
  }));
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
          select: { id: true, label: true },
        })
      : [],
  ]);
  return { accounts, categories };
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

// The user's most recent categorised rows, as the category memory reads them:
// live rows in live categories only, so a deleted category is never offered
// back. Shared by import, the "write a line" box and the ledger's picker,
// which also takes its recent picks from it (see pickerHints).
export async function loadCategoryHistory(
  userId: string,
): Promise<HistoryRow[]> {
  const history = await prisma.transaction.findMany({
    where: {
      userId,
      deletedAt: null,
      categoryId: { not: null },
      category: { deletedAt: null },
      // An AI suggestion the user has not approved is the AI's guess, not
      // the user's filing, so memory must not learn from it (ADR-005).
      NOT: { isCategorySuggestedByAi: true, isCategoryConfirmed: false },
    },
    orderBy: { date: "desc" },
    take: MEMORY_WINDOW,
    select: {
      description: true,
      categoryId: true,
      date: true,
      isCategoryConfirmed: true,
    },
  });
  return history.flatMap(({ categoryId, ...row }) =>
    categoryId ? [{ ...row, categoryId }] : [],
  );
}
