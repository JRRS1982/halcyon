// The user's possible transfers as they stand: the candidate rows from the
// database, the pairs the pure pairing makes of them, and the user's hidden
// pairs. Read by the ledger's possible-transfers view and Show strip, and by
// the AI run, which leaves paired rows alone.

import "server-only";

import { cache } from "react";
import { prisma } from "@/lib/prisma";
import { PAIR_WINDOW_DAYS } from "./import";
import {
  hiddenPairs,
  liveDismissals,
  type PairCandidate,
  pairKey,
  pairPossibleTransfers,
} from "./possibleTransfers";

const isoDay = (date: Date): string => date.toISOString().slice(0, 10);

// Every possible pair of the user's: the ones they have not hidden, or with
// `hidden`, only the ones they have. A self-join over the whole ledger, and
// one render asks twice (the Show strip's count, then the ?pairs=1 view), so
// `cache()` makes it one query per request. Never across requests: a write
// is seen on the next render.
export const currentPairs = cache(async (userId: string, hidden: boolean) => {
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
