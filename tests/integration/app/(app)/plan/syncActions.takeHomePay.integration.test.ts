import { TEST_USER_ID } from "@test/support/helpers";
import { createPlan, getPrimaryPlan } from "@/app/(app)/plan/actions";
import { syncPlan } from "@/app/(app)/plan/syncActions";
import type { IncomeSection } from "@/lib/categories/sections";
import { project } from "@/lib/plan";
import { toPlanInput } from "@/lib/plan/toPlanInput";
import { prisma } from "@/lib/prisma";

// Budget income is what reached the bank. If the plan taxes take-home pay
// again, a user's forecast shows thousands a year less to live on than they
// are paid; if it stops taxing income that arrives before tax, it shows more.

async function januaryBudget() {
  return (
    (await prisma.financialPeriod.findFirst({
      where: { userId: TEST_USER_ID },
    })) ??
    (await prisma.financialPeriod.create({
      data: {
        userId: TEST_USER_ID,
        granularity: "MONTH",
        startDate: new Date("2026-01-01"),
        endDate: new Date("2026-01-31"),
        label: "Jan 2026",
      },
    }))
  );
}

async function budgetIncome(
  label: string,
  section: IncomeSection,
  monthly: number,
) {
  const period = await januaryBudget();
  const category = await prisma.category.create({
    data: { userId: TEST_USER_ID, type: "INCOME", section, label },
  });
  const item = await prisma.budgetItem.create({
    data: {
      periodId: period.id,
      categoryId: category.id,
      type: "INCOME",
      section,
      label,
      budget: monthly,
    },
  });
  return { category, item };
}

async function firstYear() {
  const plan = await getPrimaryPlan();
  if (!plan) throw new Error("no plan");
  const year = project(toPlanInput(plan, 2026)).years[0];
  if (!year) throw new Error("no projection year");
  return year;
}

async function taxableByLabel(): Promise<Record<string, boolean>> {
  const incomes = await prisma.planIncome.findMany({
    where: { plan: { userId: TEST_USER_ID }, deletedAt: null },
  });
  return Object.fromEntries(incomes.map((i) => [i.label, i.taxable]));
}

const newPlan = () =>
  createPlan({ dateOfBirth: "1986-06-01", retirementAge: 65 });

describe("take-home pay reaching the plan (integration)", () => {
  it("leaves £4,000 a month of budgeted salary as £48,000 a year to spend", async () => {
    await budgetIncome("Salary", "SALARY", 4000);

    await newPlan();

    const year = await firstYear();
    expect(year.grossIncome).toBe(48000);
    expect(year.netIncome).toBe(48000);
    expect(year.tax).toBe(0);
  });

  it("takes tax off only the income that arrives before tax", async () => {
    await budgetIncome("Salary", "SALARY", 4000);
    await budgetIncome("Pension Income", "PENSIONS", 900);
    await budgetIncome("Side Income", "SIDE_INCOME", 500);
    await budgetIncome("Investment Income", "INVESTMENTS", 100);
    await budgetIncome("Other Income", "OTHER", 50);

    await newPlan();

    expect(await taxableByLabel()).toEqual({
      Salary: false,
      "Pension Income": false,
      "Side Income": true,
      "Investment Income": true,
      "Other Income": true,
    });
  });

  // £48,000 in hand is a higher-rate salary, so the £6,000 of side income is
  // taxed at 40%, not sheltered by an allowance the salary already used.
  it("taxes side income on top of the salary it sits beside", async () => {
    await budgetIncome("Salary", "SALARY", 4000);
    await budgetIncome("Side Income", "SIDE_INCOME", 500);

    await newPlan();

    const year = await firstYear();
    expect(year.tax).toBe(2400);
    expect(year.netIncome).toBe(51600);
  });

  it("adds a salary budgeted after the plan was made without taxing it", async () => {
    await newPlan();
    await budgetIncome("Salary", "SALARY", 4000);

    await syncPlan();

    expect(await taxableByLabel()).toEqual({ Salary: false });
    expect((await firstYear()).netIncome).toBe(48000);
  });

  // Taxable is the user's own assumption on a row that already exists: Sync
  // brings the new amount and leaves the choice alone, whichever way it went.
  it("keeps the user's own choice on a row Sync updates", async () => {
    const salary = await budgetIncome("Salary", "SALARY", 4000);
    const side = await budgetIncome("Side Income", "SIDE_INCOME", 500);
    await newPlan();
    await prisma.planIncome.updateMany({
      where: { categoryId: salary.category.id },
      data: { taxable: true },
    });
    await prisma.planIncome.updateMany({
      where: { categoryId: side.category.id },
      data: { taxable: false },
    });
    await prisma.budgetItem.update({
      where: { id: salary.item.id },
      data: { budget: 4100 },
    });
    await prisma.budgetItem.update({
      where: { id: side.item.id },
      data: { budget: 600 },
    });

    const result = await syncPlan();

    expect(result.updates).toHaveLength(2);
    expect(await taxableByLabel()).toEqual({
      Salary: true,
      "Side Income": false,
    });
  });
});
