import { TEST_USER_ID } from "@test/support/helpers";
import type { ReactElement } from "react";
import type {
  BudgetMonthSummary,
  SerializedItem,
} from "@/app/(app)/budget/BudgetSheet";
import BudgetPage from "@/app/(app)/budget/page";
import { buildAccountData } from "@/lib/accounts/creation";
import { prisma } from "@/lib/prisma";

// The harm: with transactions on, the "Past months" table under the budget
// summed the typed Actual column, which nothing fills in that mode. A month
// read one figure on its own sheet and another in the table beneath it.

const open = async (ym: string) =>
  (
    (await BudgetPage({
      searchParams: Promise.resolve({ ym }),
    })) as ReactElement<{
      initialItems: SerializedItem[];
      monthSummaries: BudgetMonthSummary[];
    }>
  ).props;

const pastMonth = async (ym: string, seenFrom: string) => {
  const { monthSummaries } = await open(seenFrom);
  const month = monthSummaries.find((summary) => summary.ym === ym);
  return month && [month.income, month.expense, month.net];
};

/** A month's income and expenses as its own sheet totals them. */
const ownSheet = async (ym: string) => {
  const { initialItems } = await open(ym);
  const total = (...types: SerializedItem["type"][]) =>
    initialItems
      .filter((item) => types.includes(item.type))
      .reduce((sum, item) => sum + item.actual, 0);
  const income = total("INCOME");
  const expense = total("EXPENSE", "REPAYMENT");
  return [income, expense, income - expense];
};

const period = (ym: string, lastDay: number, label: string) =>
  prisma.financialPeriod.create({
    data: {
      userId: TEST_USER_ID,
      startDate: new Date(`${ym}-01`),
      endDate: new Date(`${ym}-${lastDay}`),
      label,
    },
  });

/**
 * September with a row of every kind, each holding a typed Actual that is not
 * what its transactions say, and a gym payment whose category has no row.
 * October exists so September is a past month.
 */
async function septemberAndOctober() {
  const account = (
    name: string,
    type: "CURRENT_ACCOUNT" | "MORTGAGE" | "CASH_ISA",
  ) =>
    prisma.account.create({
      data: { userId: TEST_USER_ID, name, ...buildAccountData({ type }) },
    });
  const current = await account("Current", "CURRENT_ACCOUNT");
  const mortgage = await account("Halifax mortgage", "MORTGAGE");
  const isa = await account("Cash ISA", "CASH_ISA");

  const category = (
    label: string,
    type: "INCOME" | "EXPENSE",
    section: "SALARY" | "VARIABLE" | "DISCRETIONARY",
  ) =>
    prisma.category.create({
      data: { userId: TEST_USER_ID, label, type, section },
    });
  const salary = await category("Salary", "INCOME", "SALARY");
  const groceries = await category("Groceries", "EXPENSE", "VARIABLE");
  const gym = await category("Gym", "EXPENSE", "DISCRETIONARY");

  const september = await period("2026-09", 30, "September 2026");
  await period("2026-10", 31, "October 2026");

  await prisma.budgetItem.createMany({
    data: [
      {
        periodId: september.id,
        categoryId: salary.id,
        type: "INCOME",
        section: "SALARY",
        label: "Salary",
        actual: 1,
      },
      {
        periodId: september.id,
        categoryId: groceries.id,
        type: "EXPENSE",
        section: "VARIABLE",
        label: "Groceries",
        actual: 2,
      },
      {
        periodId: september.id,
        accountId: mortgage.id,
        type: "REPAYMENT",
        label: "Mortgage",
        actual: 4,
      },
      {
        periodId: september.id,
        accountId: isa.id,
        direction: "INFLOW",
        type: "TRANSFER",
        label: "ISA",
        actual: 8,
      },
    ],
  });

  const spend = (
    amount: number,
    description: string,
    to: { categoryId: string } | { transferAccountId: string },
    date = "2026-09-10",
  ) => ({
    userId: TEST_USER_ID,
    accountId: current.id,
    date: new Date(date),
    amount,
    description,
    ...to,
  });
  await prisma.transaction.createMany({
    data: [
      spend(3000, "Pay", { categoryId: salary.id }),
      spend(-400, "Tesco", { categoryId: groceries.id }),
      spend(50, "Tesco refund", { categoryId: groceries.id }),
      spend(-30, "PureGym", { categoryId: gym.id }),
      spend(-900, "Mortgage payment", { transferAccountId: mortgage.id }),
      spend(-200, "To ISA", { transferAccountId: isa.id }),
      spend(3100, "Pay", { categoryId: salary.id }, "2026-10-10"),
    ],
  });

  return { gym };
}

describe("the budget's Past months table", () => {
  // Income 3,000. Expenses 350 of groceries, 30 at the gym, which has no row
  // yet, and the 900 mortgage payment. The 200 into the ISA is neither.
  test("with transactions on, shows each month as its own sheet does", async () => {
    await septemberAndOctober();

    // Read first from October, before September's sheet has been opened and
    // given the gym a row.
    expect(await pastMonth("2026-09", "2026-10")).toEqual([3000, 1280, 1720]);
    expect(await ownSheet("2026-09")).toEqual([3000, 1280, 1720]);
    expect(await pastMonth("2026-10", "2026-09")).toEqual([3100, 0, 3100]);
  });

  // The sheet gives no row to a deleted category, so its spending is on
  // neither the sheet nor the table.
  test("leaves out a deleted category the sheet would not add a row for", async () => {
    const { gym } = await septemberAndOctober();
    await prisma.category.update({
      where: { id: gym.id },
      data: { deletedAt: new Date() },
    });

    expect(await pastMonth("2026-09", "2026-10")).toEqual([3000, 1250, 1750]);
    expect(await ownSheet("2026-09")).toEqual([3000, 1250, 1750]);
  });

  test("with transactions off, keeps the typed Actual", async () => {
    await septemberAndOctober();
    await prisma.userSettings.update({
      where: { userId: TEST_USER_ID },
      data: { transactionsEnabled: false },
    });

    expect(await pastMonth("2026-09", "2026-10")).toEqual([1, 6, -5]);
    expect(await ownSheet("2026-09")).toEqual([1, 6, -5]);
  });
});
