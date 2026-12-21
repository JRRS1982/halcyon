import { readFileSync } from "node:fs";
import { TEST_USER_ID } from "@test/support/helpers";
import { Client } from "pg";
import type { IncomeSection } from "@/lib/categories/sections";
import { prisma } from "@/lib/prisma";

// The correction runs once, unattended, over every plan. The harms here: a
// forecast that still taxes take-home pay twice, tax quietly dropped from
// income that does owe it, or a row the user set by hand being changed.

const MIGRATION = readFileSync(
  "prisma/migrations/20261218120000_mark_synced_pay_already_taxed/migration.sql",
  "utf8",
);

const OTHER_USER_ID = "00000000-0000-0000-0000-0000000000bb";

let db: Client;

beforeAll(async () => {
  db = new Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
});
afterAll(() => db.end());

const planFor = (userId: string) =>
  prisma.plan.create({
    data: { userId, dateOfBirth: new Date("1985-01-01"), retirementAge: 60 },
  });

const category = (section: IncomeSection, userId = TEST_USER_ID) =>
  prisma.category.create({
    data: { userId, type: "INCOME", section, label: section },
  });

const income = (
  planId: string,
  label: string,
  data: { categoryId?: string; taxable?: boolean; deletedAt?: Date } = {},
) =>
  prisma.planIncome.create({
    data: { planId, label, kind: "SALARY", annualAmount: 48000, ...data },
  });

const taxableByLabel = async (): Promise<Record<string, boolean>> =>
  Object.fromEntries(
    (await prisma.planIncome.findMany()).map((i) => [i.label, i.taxable]),
  );

describe("marking synced pay as already taxed", () => {
  test("a synced salary or pension stops being taxed again", async () => {
    const plan = await planFor(TEST_USER_ID);
    await income(plan.id, "Salary", {
      categoryId: (await category("SALARY")).id,
    });
    await income(plan.id, "Pension", {
      categoryId: (await category("PENSIONS")).id,
    });

    await db.query(MIGRATION);

    expect(await taxableByLabel()).toEqual({ Salary: false, Pension: false });
  });

  test("income that arrives before tax is still taxed", async () => {
    const plan = await planFor(TEST_USER_ID);
    for (const section of ["SIDE_INCOME", "INVESTMENTS", "OTHER"] as const) {
      await income(plan.id, section, {
        categoryId: (await category(section)).id,
      });
    }

    await db.query(MIGRATION);

    expect(await taxableByLabel()).toEqual({
      SIDE_INCOME: true,
      INVESTMENTS: true,
      OTHER: true,
    });
  });

  // No categoryId means the user typed the row into the plan themselves.
  test("a row added by hand in the plan is left alone, salary or not", async () => {
    const plan = await planFor(TEST_USER_ID);
    await income(plan.id, "Salary typed into the plan");
    await income(plan.id, "Typed in and untaxed", { taxable: false });

    await db.query(MIGRATION);

    expect(await taxableByLabel()).toEqual({
      "Salary typed into the plan": true,
      "Typed in and untaxed": false,
    });
  });

  test("every user's plan is corrected, not one", async () => {
    await prisma.user.create({ data: { id: OTHER_USER_ID } });
    const mine = await planFor(TEST_USER_ID);
    const theirs = await planFor(OTHER_USER_ID);
    await income(mine.id, "Mine", {
      categoryId: (await category("SALARY")).id,
    });
    await income(theirs.id, "Theirs", {
      categoryId: (await category("SALARY", OTHER_USER_ID)).id,
    });

    await db.query(MIGRATION);

    expect(await taxableByLabel()).toEqual({ Mine: false, Theirs: false });
  });

  test("a second run finds nothing left to change", async () => {
    const plan = await planFor(TEST_USER_ID);
    await income(plan.id, "Salary", {
      categoryId: (await category("SALARY")).id,
    });
    await income(plan.id, "Side", {
      categoryId: (await category("SIDE_INCOME")).id,
    });
    await db.query(MIGRATION);

    const second = await db.query(MIGRATION);

    expect(second.rowCount).toBe(0);
    expect(await taxableByLabel()).toEqual({ Salary: false, Side: true });
  });
});
