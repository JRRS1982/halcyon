// The budget-actual fence: which transactions a category's Actual is made of,
// for every reader — the budget sheet and its breakdown, the dashboard, and
// the insights briefs. One where clause, one date rule, one grouping, so the
// figures on different pages cannot drift apart.

import "server-only";

import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { type CategoryAmounts, groupCategoryAmounts } from "./actual";
import { FILED_UNDER_CATEGORY_WHERE } from "./categorisation";

/** From `start` up to, but not including, `before`. */
export type DateSpan = { start: Date; before: Date };

/**
 * A period's dates as a span. `endDate` is the period's last day (a
 * `@db.Date`, so midnight UTC), so the span runs to the day after it.
 */
export function spanOf(period: { startDate: Date; endDate: Date }): DateSpan {
  const before = new Date(period.endDate);
  before.setUTCDate(before.getUTCDate() + 1);
  return { start: period.startDate, before };
}

/**
 * The rows that count toward a category's Actual: the user's own, not
 * deleted, filed under a category (never a transfer), dated within the span.
 * Narrowed to `categoryIds` when given. Fenced on userId, per ADR-002.
 */
export function categoryActualWhere(
  userId: string,
  span: DateSpan,
  categoryIds?: string[],
): Prisma.TransactionWhereInput {
  return {
    ...FILED_UNDER_CATEGORY_WHERE,
    userId,
    deletedAt: null,
    date: { gte: span.start, lt: span.before },
    ...(categoryIds && { AND: { categoryId: { in: categoryIds } } }),
  };
}

/** Each category's signed amounts per UTC month in the span. */
export async function loadCategoryAmounts(
  userId: string,
  span: DateSpan,
  categoryIds?: string[],
): Promise<CategoryAmounts> {
  if (categoryIds?.length === 0) return groupCategoryAmounts([]);

  const rows = await prisma.transaction.findMany({
    where: categoryActualWhere(userId, span, categoryIds),
    select: { categoryId: true, amount: true, date: true },
  });
  return groupCategoryAmounts(
    rows.flatMap((row) =>
      row.categoryId
        ? [
            {
              categoryId: row.categoryId,
              amount: Number(row.amount),
              date: row.date,
            },
          ]
        : [],
    ),
  );
}
