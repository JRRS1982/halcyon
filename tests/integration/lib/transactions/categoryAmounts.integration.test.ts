// The budget-actual fence. Every page that shows a category's Actual — the
// budget sheet, its breakdown, the dashboard, the month brief — reads it
// through loadCategoryAmounts, so if this is wrong a user sees a spend that
// is missing a day, counts a deleted or transfer row, or differs by page.
import { TEST_USER_ID } from "@test/support/helpers";
import { buildAccountData } from "@/lib/accounts/creation";
import { monthRangeFor } from "@/lib/budget/period";
import { prisma } from "@/lib/prisma";
import {
  loadCategoryAmounts,
  spanOf,
} from "@/lib/transactions/categoryAmounts";

const OTHER_USER_ID = "00000000-0000-0000-0000-0000000000bb";
const NOVEMBER = monthRangeFor(2026, 10);

const seed = async (userId = TEST_USER_ID) => {
  const account = await prisma.account.create({
    data: {
      userId,
      name: "Current",
      ...buildAccountData({ type: "CURRENT_ACCOUNT" }),
    },
  });
  const savings = await prisma.account.create({
    data: { userId, name: "Savings", ...buildAccountData({ type: "SAVINGS" }) },
  });
  const food = await prisma.category.create({
    data: { userId, label: "Food", type: "EXPENSE", section: "VARIABLE" },
  });
  const spend = (
    date: string,
    amount: number,
    extra: { deletedAt?: Date; transferAccountId?: string } = {},
  ) =>
    prisma.transaction.create({
      data: {
        userId,
        accountId: account.id,
        categoryId: food.id,
        date: new Date(date),
        description: "TESCO STORES",
        amount,
        ...extra,
      },
    });
  return { food, savings, spend };
};

const novemberFood = async (categoryId: string) =>
  (await loadCategoryAmounts(TEST_USER_ID, spanOf(NOVEMBER))).of(
    NOVEMBER.startDate,
    categoryId,
  );

describe("loadCategoryAmounts (integration)", () => {
  test("a month's actual runs from its first day through its last", async () => {
    const { food, spend } = await seed();
    await spend("2026-10-31", -1);
    await spend("2026-11-01", -10);
    await spend("2026-11-30", -20);
    await spend("2026-12-01", -100);

    const amounts = await loadCategoryAmounts(TEST_USER_ID, spanOf(NOVEMBER));

    expect(amounts.buckets).toEqual([
      {
        month: NOVEMBER.startDate,
        categoryId: food.id,
        amounts: expect.arrayContaining([-10, -20]),
      },
    ]);
    expect(amounts.of(NOVEMBER.startDate, food.id)).toHaveLength(2);
  });

  test("a deleted transaction is not in the actual", async () => {
    const { food, spend } = await seed();
    await spend("2026-11-10", -10);
    await spend("2026-11-11", -99, { deletedAt: new Date() });

    expect(await novemberFood(food.id)).toEqual([-10]);
  });

  // The app's writes never leave both set, but the ledger reads such a row
  // as a transfer, and the transfer flow counts it: counting it here too
  // would put the same money in two rows of the sheet.
  test("a row holding a category and a transfer is not in the actual", async () => {
    const { food, savings, spend } = await seed();
    await spend("2026-11-10", -10);
    await spend("2026-11-11", -500, { transferAccountId: savings.id });

    expect(await novemberFood(food.id)).toEqual([-10]);
  });

  test("another user's transactions are not in the actual", async () => {
    const { food, spend } = await seed();
    await spend("2026-11-10", -10);
    await prisma.user.create({ data: { id: OTHER_USER_ID } });
    const other = await seed(OTHER_USER_ID);
    await other.spend("2026-11-10", -77);

    expect(await novemberFood(food.id)).toEqual([-10]);
    expect(await novemberFood(other.food.id)).toEqual([]);
  });

  test("buckets a window by month, and narrows to the categories asked for", async () => {
    const { food, spend } = await seed();
    const fuel = await prisma.category.create({
      data: {
        userId: TEST_USER_ID,
        label: "Fuel",
        type: "EXPENSE",
        section: "VARIABLE",
      },
    });
    await spend("2026-10-15", -5);
    await spend("2026-11-15", -10);
    await prisma.transaction.updateMany({
      where: { userId: TEST_USER_ID, amount: -10 },
      data: { categoryId: fuel.id },
    });

    const amounts = await loadCategoryAmounts(
      TEST_USER_ID,
      { start: new Date("2026-10-01"), before: new Date("2026-12-01") },
      [food.id],
    );

    expect(amounts.buckets).toEqual([
      {
        month: new Date("2026-10-01"),
        categoryId: food.id,
        amounts: [-5],
      },
    ]);
  });
});
