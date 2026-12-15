import { readFileSync } from "node:fs";
import { TEST_USER_ID } from "@test/support/helpers";
import { Client } from "pg";
import { buildAccountData } from "@/lib/accounts/creation";
import { prisma } from "@/lib/prisma";

// The clean-up runs once, unattended, against real money. The harms here: a
// budget or note the user typed disappears, spending is left under a category
// nobody can see, or a release half-applies.

const MIGRATION = readFileSync(
  "prisma/migrations/20261215180000_one_live_row_per_category/migration.sql",
  "utf8",
);
const REPORT = readFileSync("prisma/reports/budget-duplicates.sql", "utf8");

let db: Client;

const dropFences = () =>
  db.query(`
    DROP INDEX IF EXISTS "BudgetItem_period_category_live";
    DROP INDEX IF EXISTS "Category_user_type_section_name_live";
  `);

beforeAll(async () => {
  db = new Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
});
beforeEach(dropFences);
// Put the fences back for whatever runs next, over an empty table so that a
// deliberately undecided group cannot stop them.
afterEach(async () => {
  await dropFences();
  await db.query('TRUNCATE "Category", "BudgetItem" CASCADE');
  await db.query(MIGRATION);
});
afterAll(() => db.end());

const month = (startDate = "2026-10-01", label = "October 2026") =>
  prisma.financialPeriod.create({
    data: {
      userId: TEST_USER_ID,
      startDate: new Date(startDate),
      endDate: new Date(startDate),
      label,
    },
  });

const category = (
  label: string,
  data: {
    section?: "FIXED" | "VARIABLE";
    createdAt?: Date;
    deletedAt?: Date;
  } = {},
) =>
  prisma.category.create({
    data: {
      userId: TEST_USER_ID,
      type: "EXPENSE",
      section: "FIXED",
      label,
      ...data,
    },
  });

const row = (
  periodId: string,
  categoryId: string | null,
  data: {
    section?: "FIXED" | "VARIABLE";
    budget?: number;
    actual?: number;
    notes?: string;
    createdAt?: Date;
  } = {},
) =>
  prisma.budgetItem.create({
    data: {
      periodId,
      categoryId,
      type: "EXPENSE",
      section: "FIXED",
      label: "Rent",
      ...data,
    },
  });

const liveRows = async () =>
  (
    await prisma.budgetItem.findMany({
      where: { deletedAt: null },
      select: { id: true },
    })
  )
    .map((item) => item.id)
    .sort();

const report = async () =>
  (
    await db.query<{ action: string; what: string; name: string }>(REPORT)
  ).rows.map(({ action, what, name }) => `${action} ${what} ${name}`);

const early = new Date("2026-10-01");
const late = new Date("2026-10-02");

describe("duplicate budget rows", () => {
  test("the budgeted row stays and the empty one goes", async () => {
    const period = await month();
    const rent = await category("Rent");
    await row(period.id, rent.id, { createdAt: early });
    const budgeted = await row(period.id, rent.id, {
      budget: 900,
      createdAt: late,
    });

    expect(await report()).toEqual([
      "keep budget row Rent",
      "remove budget row Rent",
    ]);
    await db.query(MIGRATION);

    expect(await liveRows()).toEqual([budgeted.id]);
  });

  test.each([
    ["a note", { notes: "paid by standing order" }],
    ["a typed actual", { actual: 850 }],
  ])("a row holding only %s counts as filled", async (_, data) => {
    const period = await month();
    const rent = await category("Rent");
    await row(period.id, rent.id, { createdAt: early });
    const filled = await row(period.id, rent.id, { ...data, createdAt: late });

    await db.query(MIGRATION);

    expect(await liveRows()).toEqual([filled.id]);
  });

  test("with every row empty, the oldest stays", async () => {
    const period = await month();
    const rent = await category("Rent");
    await row(period.id, rent.id, { createdAt: late });
    const oldest = await row(period.id, rent.id, { createdAt: early });
    await row(period.id, rent.id, { createdAt: late });

    await db.query(MIGRATION);

    expect(await liveRows()).toEqual([oldest.id]);
  });

  test("the same category in two months, and unlinked rows, are left alone", async () => {
    const october = await month();
    const november = await month("2026-11-01", "November 2026");
    const rent = await category("Rent");
    const rows = [
      await row(october.id, rent.id),
      await row(november.id, rent.id),
      await row(october.id, null),
      await row(october.id, null),
    ];

    expect(await report()).toEqual([]);
    await db.query(MIGRATION);

    expect(await liveRows()).toEqual(rows.map((item) => item.id).sort());
  });

  test("two filled rows stop the migration, and nothing at all changes", async () => {
    const period = await month();
    const rent = await category("Rent");
    const gas = await category("Gas");
    await row(period.id, rent.id, { budget: 900, createdAt: early });
    await row(period.id, rent.id, { budget: 950, createdAt: late });
    await row(period.id, rent.id, { createdAt: late });
    // A group the migration could have settled: it must wait too.
    await row(period.id, gas.id, { budget: 50 });
    await row(period.id, gas.id);
    const before = await liveRows();

    expect(await report()).toEqual([
      "YOU DECIDE budget row Rent",
      "YOU DECIDE budget row Rent",
      "remove budget row Rent",
      "keep budget row Rent",
      "remove budget row Rent",
    ]);
    await expect(db.query(MIGRATION)).rejects.toThrow(
      "Nothing was changed: 1 duplicate group(s) need the owner's decision",
    );

    expect(await liveRows()).toEqual(before);
    const { rows } = await db.query(
      `SELECT 1 FROM pg_indexes WHERE indexname IN
        ('BudgetItem_period_category_live', 'Category_user_type_section_name_live')`,
    );
    expect(rows).toEqual([]);
  });
});

describe("duplicate categories", () => {
  test("fold into the one in use, with transactions, budgets, notes and plan rows", async () => {
    const october = await month();
    const november = await month("2026-11-01", "November 2026");
    const unused = await category("rent ", { createdAt: early });
    const used = await category("Rent", { createdAt: late });
    const other = await category("RENT", { createdAt: new Date("2026-10-03") });
    const account = await prisma.account.create({
      data: {
        userId: TEST_USER_ID,
        name: "Monzo",
        ...buildAccountData({ type: "CURRENT_ACCOUNT" }),
      },
    });
    const spend = (categoryId: string) =>
      prisma.transaction.create({
        data: {
          userId: TEST_USER_ID,
          accountId: account.id,
          categoryId,
          date: new Date("2026-10-05"),
          amount: -100,
          description: "Landlord",
        },
      });
    await spend(used.id);
    await spend(other.id);
    const kept = await row(october.id, other.id, {
      budget: 900,
      notes: "standing order",
    });
    await row(october.id, used.id);
    const moved = await row(november.id, other.id, { budget: 910 });
    const plan = await prisma.plan.create({
      data: {
        userId: TEST_USER_ID,
        dateOfBirth: new Date("1985-01-01"),
        retirementAge: 67,
      },
    });
    const planRow = await prisma.planExpense.create({
      data: {
        planId: plan.id,
        categoryId: other.id,
        label: "Rent",
        section: "FIXED",
        annualAmount: 10800,
      },
    });
    await prisma.planExpense.create({
      data: { planId: plan.id, categoryId: used.id, label: "Rent" },
    });
    await prisma.planExpense.create({
      data: {
        planId: plan.id,
        categoryId: unused.id,
        label: "Rent",
        deletedAt: early,
      },
    });

    await db.query(MIGRATION);

    const live = await prisma.category.findMany({
      where: { deletedAt: null },
      select: { id: true },
    });
    expect(live).toEqual([{ id: used.id }]);
    expect(
      await prisma.transaction.count({ where: { categoryId: used.id } }),
    ).toBe(2);
    expect(await liveRows()).toEqual([kept.id, moved.id].sort());
    const budgets = await prisma.budgetItem.findMany({
      where: { deletedAt: null },
      orderBy: { budget: "asc" },
      select: { categoryId: true, budget: true, notes: true },
    });
    expect(
      budgets.map((b) => [b.categoryId, Number(b.budget), b.notes]),
    ).toEqual([
      [used.id, 900, "standing order"],
      [used.id, 910, null],
    ]);
    const planRows = await prisma.planExpense.findMany({
      where: { deletedAt: null },
      select: { id: true, categoryId: true },
    });
    expect(planRows).toEqual([{ id: planRow.id, categoryId: used.id }]);
  });

  test("the same name in two sections is two categories, and stays two", async () => {
    await category("Insurance");
    await category("Insurance", { section: "VARIABLE" });

    await db.query(MIGRATION);

    expect(await prisma.category.count({ where: { deletedAt: null } })).toBe(2);
  });

  test("both budgeted in one month is the owner's decision", async () => {
    const period = await month();
    const first = await category("Rent");
    const second = await category("rent");
    await row(period.id, first.id, { budget: 900 });
    await row(period.id, second.id, { budget: 50 });

    expect((await report()).slice(0, 2)).toEqual([
      "YOU DECIDE budget row Rent",
      "YOU DECIDE budget row Rent",
    ]);
    await expect(db.query(MIGRATION)).rejects.toThrow("Nothing was changed");

    expect(await prisma.category.count({ where: { deletedAt: null } })).toBe(2);
  });
});

describe("rows in another section than their category", () => {
  const sectionsReport = async () =>
    (
      await db.query<{
        action: string;
        place: string;
        section: string;
        new_section: string | null;
      }>(REPORT)
    ).rows
      .filter((line) => line.new_section !== null)
      .map((line) =>
        [line.action, line.place, line.section, line.new_section].join(" "),
      );

  test("move to it in every month, amounts and notes as they were", async () => {
    const october = await month();
    const november = await month("2026-11-01", "November 2026");
    const insurance = await category("Insurance");
    const variable = { section: "VARIABLE" } as const;
    await row(october.id, insurance.id, {
      ...variable,
      budget: 40,
      actual: 38,
      notes: "renews in May",
    });
    await row(november.id, insurance.id, { ...variable, budget: 45 });
    const unlinked = await row(november.id, null, variable);

    expect(await sectionsReport()).toEqual([
      "move October 2026 VARIABLE FIXED",
      "move November 2026 VARIABLE FIXED",
    ]);
    await db.query(MIGRATION);

    const rows = await prisma.budgetItem.findMany({
      where: { categoryId: insurance.id },
      orderBy: { budget: "asc" },
    });
    expect(
      rows.map((b) => [b.section, Number(b.budget), Number(b.actual), b.notes]),
    ).toEqual([
      ["FIXED", 40, 38, "renews in May"],
      ["FIXED", 45, 0, null],
    ]);
    const { section } = await prisma.budgetItem.findUniqueOrThrow({
      where: { id: unlinked.id },
    });
    expect(section).toBe("VARIABLE");
  });

  // The clash a move could make: matching a category by name alone put one
  // "Insurance" row in each section, both on the Fixed category, so the Variable
  // one would land beside the Fixed one.
  test("two rows on one category in different sections settle to one before any move", async () => {
    const period = await month();
    const insurance = await category("Insurance");
    await row(period.id, insurance.id, { createdAt: early });
    const budgeted = await row(period.id, insurance.id, {
      section: "VARIABLE",
      budget: 40,
      createdAt: late,
    });

    expect(await sectionsReport()).toEqual([
      "keep October 2026 VARIABLE FIXED",
    ]);
    await db.query(MIGRATION);

    expect(
      await prisma.budgetItem.findMany({
        where: { deletedAt: null },
        select: { id: true, section: true },
      }),
    ).toEqual([{ id: budgeted.id, section: "FIXED" }]);
  });

  test("with both of those budgeted the migration stops, and no row anywhere moves", async () => {
    const october = await month();
    const november = await month("2026-11-01", "November 2026");
    const insurance = await category("Insurance");
    const variable = { section: "VARIABLE", budget: 40 } as const;
    await row(october.id, insurance.id, { budget: 90 });
    await row(october.id, insurance.id, variable);
    await row(november.id, insurance.id, variable);

    await expect(db.query(MIGRATION)).rejects.toThrow("Nothing was changed");

    expect(
      await prisma.budgetItem.count({
        where: { deletedAt: null, section: "VARIABLE" },
      }),
    ).toBe(2);
  });

  test("a row whose category folds into another follows it to that section", async () => {
    const period = await month();
    const kept = await category("Insurance", { createdAt: early });
    const folded = await category("insurance ", { createdAt: late });
    await row(period.id, folded.id, { section: "VARIABLE", budget: 40 });
    await row(period.id, kept.id, { budget: 0 });

    await db.query(MIGRATION);

    const rows = await prisma.budgetItem.findMany({
      where: { deletedAt: null },
      include: { linkedCategory: true },
    });
    expect(
      rows.map((b) => [
        b.section,
        b.linkedCategory?.section,
        b.linkedCategory?.deletedAt,
        Number(b.budget),
      ]),
    ).toEqual([["FIXED", "FIXED", null, 40]]);
  });

  // Moving it would turn past spending into income and change the month's
  // totals, which nobody asked for.
  test("a row whose category has since become income is listed and left alone", async () => {
    const period = await month();
    const refunds = await category("Refunds");
    const spent = await row(period.id, refunds.id, { budget: 40 });
    await prisma.category.update({
      where: { id: refunds.id },
      data: { type: "INCOME", section: "OTHER" },
    });

    expect(await report()).toEqual(["leave budget row Rent"]);
    await db.query(MIGRATION);

    expect(
      await prisma.budgetItem.findUniqueOrThrow({ where: { id: spent.id } }),
    ).toMatchObject({ type: "EXPENSE", section: "FIXED", deletedAt: null });
  });
});

describe("plan rows", () => {
  test("two amounts in one plan for categories that fold together are the owner's decision", async () => {
    const plan = await prisma.plan.create({
      data: {
        userId: TEST_USER_ID,
        dateOfBirth: new Date("1985-01-01"),
        retirementAge: 67,
      },
    });
    for (const [label, annualAmount] of [
      ["Rent", 10800],
      ["rent", 600],
    ] as const) {
      const { id } = await category(label);
      await prisma.planExpense.create({
        data: { planId: plan.id, categoryId: id, label, annualAmount },
      });
    }

    expect((await report()).slice(0, 2)).toEqual([
      "YOU DECIDE plan expense Rent",
      "YOU DECIDE plan expense rent",
    ]);
    await expect(db.query(MIGRATION)).rejects.toThrow("Nothing was changed");

    expect(await prisma.planExpense.count({ where: { deletedAt: null } })).toBe(
      2,
    );
  });
});

describe("afterwards the database refuses a duplicate", () => {
  beforeEach(() => db.query(MIGRATION));

  test("a second live row for a category in a month, but not a re-add after a delete", async () => {
    const period = await month();
    const rent = await category("Rent");
    const first = await row(period.id, rent.id);

    await expect(row(period.id, rent.id)).rejects.toThrow();

    await prisma.budgetItem.update({
      where: { id: first.id },
      data: { deletedAt: new Date() },
    });
    await expect(row(period.id, rent.id)).resolves.toBeDefined();
  });

  test("a second live category of the same name, whatever its case and spaces", async () => {
    await category("Council Tax");

    await expect(category("  council   TAX ")).rejects.toThrow();
    await expect(
      category("Council Tax", { section: "VARIABLE" }),
    ).resolves.toBeDefined();
    await expect(
      category("Council Tax", { deletedAt: new Date() }),
    ).resolves.toBeDefined();
  });
});
