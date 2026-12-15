// The transactions a budget row's Actual is made of, as its popover lists
// them: a category row through the category fence, an account row through
// the transfer fence. Read by the budget breakdown and by the ledger's
// "Open in ledger" for a counted row, so both show the same rows.

import "server-only";

import { prisma } from "@/lib/prisma";
import { categoryActualWhere, type DateSpan } from "./categoryAmounts";
import { transferLegs } from "./transferAmounts";
import { countedTransferLegs } from "./transfers";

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
  span: DateSpan,
): Promise<BreakdownLine[]> {
  const rows = await prisma.transaction.findMany({
    where: categoryActualWhere(userId, span, [categoryId]),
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

// The transfer legs an account's Actual counted in a span, oldest first:
// the same legs, through the same source rule, as getTransferFlowByAccount.
export async function getTransferBreakdown(
  userId: string,
  accountId: string,
  span: DateSpan,
): Promise<BreakdownLine[]> {
  const legs = await transferLegs(userId, span);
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
