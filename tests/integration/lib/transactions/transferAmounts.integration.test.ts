// The transfer half of the budget-actual fence. Every transfer or debt
// payment Actual — the budget sheet, its breakdown, the dashboard, the
// ledger's "Open in ledger" — reads its legs through transferLegs, so if this
// is wrong a user sees a flow missing a month's first or last day, counting
// the next month's 1st, or counting a deleted or another user's row.
import { TEST_USER_ID } from "@test/support/helpers";
import { buildAccountData } from "@/lib/accounts/creation";
import { monthRangeFor } from "@/lib/budget/period";
import { prisma } from "@/lib/prisma";
import { getTransferBreakdown } from "@/lib/transactions/breakdownLines";
import { spanOf } from "@/lib/transactions/categoryAmounts";
import {
  getTransferFlowByAccount,
  getTransferFlowByMonthAndAccount,
} from "@/lib/transactions/transferAmounts";
import { monthAccountKey } from "@/lib/transactions/transfers";

const OTHER_USER_ID = "00000000-0000-0000-0000-0000000000bb";
const NOVEMBER = monthRangeFor(2026, 10);

const seed = async (userId = TEST_USER_ID) => {
  const account = (name: string) =>
    prisma.account.create({
      data: {
        userId,
        name,
        ...buildAccountData({ type: "CURRENT_ACCOUNT" }),
      },
    });
  const current = await account("Current");
  const savings = await account("Savings");
  const move = (date: string, amount: number, deletedAt?: Date) =>
    prisma.transaction.create({
      data: {
        userId,
        accountId: current.id,
        transferAccountId: savings.id,
        date: new Date(date),
        description: "TO SAVINGS",
        amount,
        deletedAt,
      },
    });
  return { current, savings, move };
};

describe("transfer fence (integration)", () => {
  test("a month's flow runs from its first day through its last", async () => {
    const { current, savings, move } = await seed();
    await move("2026-10-31", -1);
    await move("2026-11-01", -10);
    await move("2026-11-30", -20);
    await move("2026-12-01", -100);

    const flow = await getTransferFlowByMonthAndAccount(
      TEST_USER_ID,
      spanOf(NOVEMBER),
    );

    // Every bucket, so a neighbouring month's row cannot hide in its own.
    expect(flow).toEqual(
      new Map([
        [monthAccountKey(NOVEMBER.startDate, current.id), -30],
        [monthAccountKey(NOVEMBER.startDate, savings.id), 30],
      ]),
    );
  });

  test("the breakdown lists exactly the legs the flow counts", async () => {
    const { savings, move } = await seed();
    await move("2026-10-31", -1);
    const first = await move("2026-11-01", -10);
    const last = await move("2026-11-30", -20);
    await move("2026-12-01", -100);

    const span = spanOf(NOVEMBER);
    const [flow, lines] = await Promise.all([
      getTransferFlowByAccount(TEST_USER_ID, span),
      getTransferBreakdown(TEST_USER_ID, savings.id, span),
    ]);

    expect(lines.map((line) => line.id)).toEqual([first.id, last.id]);
    expect(flow.get(savings.id)).toBe(30);
  });

  test("a deleted or another user's transfer is not in the flow", async () => {
    const { savings, move } = await seed();
    await move("2026-11-10", -10);
    await move("2026-11-11", -99, new Date());
    await prisma.user.create({ data: { id: OTHER_USER_ID } });
    const other = await seed(OTHER_USER_ID);
    await other.move("2026-11-12", -500);

    const flow = await getTransferFlowByAccount(TEST_USER_ID, spanOf(NOVEMBER));

    expect(flow.get(savings.id)).toBe(10);
    expect(flow.has(other.savings.id)).toBe(false);
  });
});
