// The transfer half of the budget-actual fence: which transactions an
// account-keyed row's Actual (a transfer or a debt payment) is made of, for
// every reader — the budget sheet and its breakdown, the dashboard, and the
// ledger's "Open in ledger" for a counted row. The account-keyed mirror of
// categoryAmounts.ts, on the same half-open DateSpan.

import "server-only";

import { prisma } from "@/lib/prisma";
import type { DateSpan } from "./categoryAmounts";
import {
  type DatedTransferLeg,
  netTransfersByMonthAndAccount,
  netTransfersForAccounts,
} from "./transfers";

type StoredTransferLeg = DatedTransferLeg & {
  id: string;
  description: string;
};

// Every transfer-tagged transaction in the span as a signed leg: its owning
// account, its counterparty, and the amount. Fenced on userId — per ADR-002
// the server Prisma role bypasses RLS, so this filter is the boundary. Shared
// by every transfer reader so their fencing can never drift apart.
export async function transferLegs(
  userId: string,
  span: DateSpan,
): Promise<StoredTransferLeg[]> {
  const rows = await prisma.transaction.findMany({
    where: {
      userId,
      deletedAt: null,
      transferAccountId: { not: null },
      date: { gte: span.start, lt: span.before },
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

// Net transfer flow per account for a span, signed relative to each account.
// One query, and netTransfersForAccounts decides which source counts.
export async function getTransferFlowByAccount(
  userId: string,
  span: DateSpan,
): Promise<Map<string, number>> {
  const legs = await transferLegs(userId, span);

  // Both arguments are the same legs: a leg is "owned" by its own account and
  // "points at" its counterparty. The pure function picks one source per
  // counterparty pair, so passing the whole set to both is correct, not
  // double-counting.
  return netTransfersForAccounts(legs, legs);
}

// The same flow bucketed by (UTC month, account), for a span covering more
// than one month — the dashboard's twelve. One query for the whole span, the
// account-keyed mirror of loadCategoryAmounts's month buckets; look a
// row up with monthAccountKey(period.startDate, item.accountId).
export async function getTransferFlowByMonthAndAccount(
  userId: string,
  span: DateSpan,
): Promise<Map<string, number>> {
  return netTransfersByMonthAndAccount(await transferLegs(userId, span));
}
