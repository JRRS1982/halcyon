// The budget sheet's "Past months" table: income and expenses for the user's
// most recent recorded months, each as that month's own sheet totals them.

import "server-only";

import { monthFlow } from "@/lib/dashboard/series";
import { prisma } from "@/lib/prisma";
import {
  accountActual,
  isAccountKeyed,
  netActual,
} from "@/lib/transactions/actual";
import {
  loadCategoryAmounts,
  spanOf,
} from "@/lib/transactions/categoryAmounts";
import { getTransferFlowByMonthAndAccount } from "@/lib/transactions/transferAmounts";
import { monthAccountKey } from "@/lib/transactions/transfers";

const MONTHS_SHOWN = 12;

export type PastMonth = {
  startDate: Date;
  label: string;
  income: number;
  expense: number;
};

/**
 * The user's latest recorded months, newest first, with each month's income
 * and expenses. With transactions off those are the typed Actuals. With
 * transactions on they are read from the transactions the way the month's own
 * sheet reads them, in one query for the whole window rather than one a month.
 */
export async function loadPastMonths(
  userId: string,
  transactionsEnabled: boolean,
): Promise<PastMonth[]> {
  const periods = await prisma.financialPeriod.findMany({
    where: { userId, granularity: "MONTH" },
    orderBy: { startDate: "desc" },
    take: MONTHS_SHOWN,
    select: {
      startDate: true,
      endDate: true,
      label: true,
      items: {
        where: { deletedAt: null },
        select: {
          type: true,
          actual: true,
          categoryId: true,
          accountId: true,
          direction: true,
        },
      },
    },
  });
  type Period = (typeof periods)[number];
  const totalled = (
    rowsOf: (period: Period) => Parameters<typeof monthFlow>[0],
  ) =>
    periods.map((period) => ({
      startDate: period.startDate,
      label: period.label,
      ...monthFlow(rowsOf(period)),
    }));

  const newest = periods[0];
  const oldest = periods.at(-1);
  if (!transactionsEnabled || !newest || !oldest) {
    return totalled((period) =>
      period.items.map((item) => ({
        type: item.type,
        actual: Number(item.actual),
      })),
    );
  }

  const span = spanOf({ startDate: oldest.startDate, endDate: newest.endDate });
  const amounts = await loadCategoryAmounts(userId, span);
  const transferFlow = periods.some((period) =>
    period.items.some((item) => isAccountKeyed(item.type)),
  )
    ? await getTransferFlowByMonthAndAccount(userId, span)
    : new Map<string, number>();

  // A category with transactions in a month and no row there. The sheet adds
  // the row when that month is opened, if the category is still live, so the
  // month's totals count it whether or not that has happened yet.
  const withoutRow = (period: Period) =>
    amounts.buckets.filter(
      (bucket) =>
        bucket.month.getTime() === period.startDate.getTime() &&
        !period.items.some((item) => item.categoryId === bucket.categoryId),
    );
  const idsWithoutRow = [
    ...new Set(periods.flatMap(withoutRow).map((bucket) => bucket.categoryId)),
  ];
  const typeWithoutRow = new Map(
    idsWithoutRow.length === 0
      ? []
      : (
          await prisma.category.findMany({
            where: { id: { in: idsWithoutRow }, userId, deletedAt: null },
            select: { id: true, type: true },
          })
        ).map((category) => [category.id, category.type]),
  );

  return totalled((period) => [
    ...period.items.map((item) => ({
      type: item.type,
      actual: isAccountKeyed(item.type)
        ? accountActual(
            transferFlow.get(
              monthAccountKey(period.startDate, item.accountId ?? ""),
            ) ?? 0,
            item.type,
            item.direction,
          )
        : netActual(
            amounts.of(period.startDate, item.categoryId ?? ""),
            item.type,
          ),
    })),
    ...withoutRow(period).flatMap((bucket) => {
      const type = typeWithoutRow.get(bucket.categoryId);
      return type ? [{ type, actual: netActual(bucket.amounts, type) }] : [];
    }),
  ]);
}
