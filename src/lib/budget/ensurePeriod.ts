import type { Prisma, PrismaClient } from "@prisma/client";

// Either the long-lived client or a transaction's. Callers that need the period
// and something else to succeed or fail together pass a transaction client.
export type PrismaClientOrTransaction = PrismaClient | Prisma.TransactionClient;

export type MonthRange = {
  startDate: Date;
  endDate: Date;
  label: string;
};

// Per-user ceiling on FinancialPeriod rows.
//
// A month is one row and nothing bounded how many a caller could mint:
// ensurePeriodForMonth takes a (year, month) pair, so a loop over distinct
// years grew the shared table without limit — storage, backup size, and every
// period-scanning query (dashboard KPIs, the data export) slowing for the whole
// project. Sizing, in the spirit of MAX_TRANSACTIONS_PER_USER: a century of
// monthly use is 1,200 rows, so this only ever bites automated abuse. The year
// bounds on calendarYear cap the key space at 3,600, so this is the tighter of
// the two and the one that binds.
export const MAX_PERIODS_PER_USER = 1200;

/**
 * The user's FinancialPeriod for a month, created if it doesn't exist yet.
 *
 * Lives here rather than in budget/actions.ts because that file is "use server"
 * — every export in it becomes a server action, and a server action cannot take
 * a Prisma transaction client as an argument. Both the budget and balance
 * sheets need this inside a transaction: their "add row" buttons create the
 * period and the first row together, and a period with nothing in it is a month
 * that looks visited but is empty.
 */
export async function ensurePeriodForMonthIn(
  db: PrismaClientOrTransaction,
  userId: string,
  range: MonthRange,
) {
  const where = {
    userId_granularity_startDate: {
      userId,
      granularity: "MONTH",
      startDate: range.startDate,
    },
  } as const;
  const existing = await db.financialPeriod.findUnique({ where });
  if (existing) return existing;

  // Counted only on the create path, so navigating between months a user
  // already has costs nothing extra. Reading is never capped — an account at
  // the ceiling must still be able to open the months it owns.
  //
  // Check-then-write, so concurrent calls can each read the same count and all
  // proceed: the real ceiling is MAX_PERIODS_PER_USER plus whatever was in
  // flight. Accepted. The overshoot is bounded by concurrency and self-limits
  // immediately — the next count is over the line and every later create is
  // refused — so it turns "unlimited rows" into "1,200 and a bit", which is
  // what the cap is for. Closing it properly needs a per-user advisory lock or
  // SERIALIZABLE isolation, and this helper runs inside callers' own
  // transactions, where either would be a deadlock risk for no real gain.
  // MAX_TRANSACTIONS_PER_USER has the same shape and the same reasoning.
  const held = await db.financialPeriod.count({ where: { userId } });
  if (held >= MAX_PERIODS_PER_USER) {
    throw new Error(
      `You have reached the maximum number of months (${MAX_PERIODS_PER_USER}).`,
    );
  }

  // Two first writes to a month can both get here; the second keeps the row
  // the first made rather than failing on the unique (user, month).
  await db.financialPeriod.createMany({
    data: [
      {
        userId,
        granularity: "MONTH",
        startDate: range.startDate,
        endDate: range.endDate,
        label: range.label,
      },
    ],
    skipDuplicates: true,
  });
  return db.financialPeriod.findUniqueOrThrow({ where });
}

/**
 * Holds a month still until the transaction ends. Whatever adds rows to a month
 * takes this first, so adds, copies and the page's own fill-in run one after
 * another. Without it they deadlock: an insert claims its place in the unique
 * index and then waits for the month, while a copy holding the month waits for
 * that place.
 */
export async function lockPeriod(
  tx: Prisma.TransactionClient,
  periodId: string,
): Promise<void> {
  await tx.$queryRaw`
    SELECT 1 FROM "FinancialPeriod" WHERE "id" = ${periodId}::uuid FOR UPDATE`;
}
