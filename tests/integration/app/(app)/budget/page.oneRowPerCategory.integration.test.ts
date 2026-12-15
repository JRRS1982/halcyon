import { addRow } from "@test/support/budget";
import { TEST_USER_ID } from "@test/support/helpers";
import type { ReactElement } from "react";
import {
  copyPeriodFrom,
  createItemForMonth,
  deleteItem,
  updateItem,
} from "@/app/(app)/budget/actions";
import type { SerializedItem } from "@/app/(app)/budget/BudgetSheet";
import BudgetPage from "@/app/(app)/budget/page";
import { buildAccountData } from "@/lib/accounts/creation";
import { prisma } from "@/lib/prisma";

// Every test here guards one harm: the budget shows a category on two rows,
// each carrying its whole actual, so the month's totals count it twice.

const NAMES = ["Rent", "Utilities", "Council Tax", "Insurance", "Phone"];

const renderOctober = async () => {
  const element = (await BudgetPage({
    searchParams: Promise.resolve({ ym: "2026-10" }),
  })) as ReactElement<{ initialItems: SerializedItem[] }>;
  return element.props.initialItems;
};

async function octoberSpending() {
  const account = await prisma.account.create({
    data: {
      userId: TEST_USER_ID,
      name: "Monzo",
      ...buildAccountData({ type: "CURRENT_ACCOUNT" }),
    },
  });
  for (const label of NAMES) {
    const category = await prisma.category.create({
      data: { userId: TEST_USER_ID, type: "EXPENSE", section: "FIXED", label },
    });
    await prisma.transaction.create({
      data: {
        userId: TEST_USER_ID,
        accountId: account.id,
        categoryId: category.id,
        date: new Date("2026-10-05"),
        amount: -100,
        description: label,
      },
    });
  }
}

const october = () =>
  prisma.financialPeriod.create({
    data: {
      userId: TEST_USER_ID,
      startDate: new Date("2026-10-01"),
      endDate: new Date("2026-10-31"),
      label: "October 2026",
    },
  });

const liveLabels = async (ym: string) =>
  (
    await prisma.budgetItem.findMany({
      where: {
        deletedAt: null,
        period: { startDate: new Date(`${ym}-01`) },
      },
      select: { label: true },
    })
  )
    .map((row) => row.label)
    .sort();

describe("rendering the budget", () => {
  test("two renders of a month at once give each category one row", async () => {
    await octoberSpending();
    await october();

    await Promise.all([renderOctober(), renderOctober(), renderOctober()]);

    expect(await liveLabels("2026-10")).toEqual([...NAMES].sort());
    const items = await renderOctober();
    expect(items.reduce((sum, item) => sum + item.actual, 0)).toBe(500);
  });

  test("two first-ever renders of a month both succeed", async () => {
    await octoberSpending();

    await Promise.all([renderOctober(), renderOctober(), renderOctober()]);

    expect(await liveLabels("2026-10")).toEqual([...NAMES].sort());
  });

  test("a render during 'Fill from another month' leaves the copied rows alone", async () => {
    await octoberSpending();
    for (const label of NAMES) {
      await addRow({
        year: 2026,
        month: 8,
        type: "EXPENSE",
        section: "FIXED",
        label,
        budget: 120,
      });
    }
    await october();
    const source = await prisma.financialPeriod.findFirstOrThrow({
      where: { startDate: new Date("2026-09-01") },
    });

    await Promise.all([
      copyPeriodFrom({
        sourcePeriodId: source.id,
        targetYear: 2026,
        targetMonth: 9,
      }),
      renderOctober(),
      renderOctober(),
    ]);

    expect(await liveLabels("2026-10")).toEqual([...NAMES].sort());
    const items = await renderOctober();
    expect(items.map((item) => item.budget)).toEqual(NAMES.map(() => 120));
  });

  test("two copies into one month at once leave one set of rows", async () => {
    await octoberSpending();
    for (const label of NAMES) {
      await addRow({
        year: 2026,
        month: 8,
        type: "EXPENSE",
        section: "FIXED",
        label,
        budget: 120,
      });
    }
    await october();
    const source = await prisma.financialPeriod.findFirstOrThrow({
      where: { startDate: new Date("2026-09-01") },
    });
    const copy = () =>
      copyPeriodFrom({
        sourcePeriodId: source.id,
        targetYear: 2026,
        targetMonth: 9,
      });

    await Promise.all([copy(), copy()]);

    expect(await liveLabels("2026-10")).toEqual([...NAMES].sort());
  });
});

const groceries = { year: 2026, month: 9, type: "EXPENSE" } as const;
const REFUSED = { ok: false, reason: "Groceries is already in this month" };

describe("adding and renaming rows", () => {
  test("the same name in two sections keeps separate actuals", async () => {
    const account = await prisma.account.create({
      data: {
        userId: TEST_USER_ID,
        name: "Monzo",
        ...buildAccountData({ type: "CURRENT_ACCOUNT" }),
      },
    });
    const spend = (categoryId: string | null, amount: number) =>
      prisma.transaction.create({
        data: {
          userId: TEST_USER_ID,
          accountId: account.id,
          categoryId,
          date: new Date("2026-10-05"),
          amount,
          description: "Aviva",
        },
      });
    const { item: fixed } = await addRow({
      ...groceries,
      section: "FIXED",
      label: "Insurance",
    });
    const { item: variable } = await addRow({
      ...groceries,
      section: "VARIABLE",
      label: "Insurance",
    });
    await spend(fixed.categoryId, -40);
    await spend(variable.categoryId, -7);

    const items = await renderOctober();

    expect(items.map((item) => [item.section, item.actual])).toEqual([
      ["FIXED", 40],
      ["VARIABLE", 7],
    ]);
  });

  test("adding a name the month has is refused in words the user can read", async () => {
    await addRow({ ...groceries, section: "VARIABLE", label: "Groceries" });

    expect(
      await createItemForMonth({
        ...groceries,
        section: "VARIABLE",
        label: " Groceries",
      }),
    ).toEqual(REFUSED);
    expect(await liveLabels("2026-10")).toEqual(["Groceries"]);
  });

  test("adding one name twice at once leaves one row and one category", async () => {
    const add = () =>
      createItemForMonth({
        ...groceries,
        section: "VARIABLE",
        label: "Groceries",
      });

    const outcomes = await Promise.all([add(), add(), add()]);

    expect(outcomes.filter((outcome) => outcome.ok)).toHaveLength(1);
    expect(await liveLabels("2026-10")).toEqual(["Groceries"]);
    expect(await prisma.category.count()).toBe(1);
  });

  test("a deleted row can be added again", async () => {
    const { item } = await addRow({
      ...groceries,
      section: "VARIABLE",
      label: "Groceries",
    });
    await deleteItem({ itemId: item.id });

    const { item: again } = await addRow({
      ...groceries,
      section: "VARIABLE",
      label: "groceries",
    });

    expect(again.categoryId).toBe(item.categoryId);
  });

  test("renaming onto a name the month has is refused and changes nothing", async () => {
    await addRow({ ...groceries, section: "VARIABLE", label: "Groceries" });
    const { item } = await addRow({
      ...groceries,
      section: "VARIABLE",
      label: "Food",
      budget: 50,
    });

    expect(await updateItem({ itemId: item.id, label: "Groceries" })).toEqual(
      REFUSED,
    );
    expect(await liveLabels("2026-10")).toEqual(["Food", "Groceries"]);
  });

  test("renaming two rows to one name at once lets one through", async () => {
    const rows = await Promise.all(
      ["Food", "Shopping"].map((label) =>
        addRow({ ...groceries, section: "VARIABLE", label }),
      ),
    );

    const outcomes = await Promise.all(
      rows.map(({ item }) =>
        updateItem({ itemId: item.id, label: "Groceries" }),
      ),
    );

    expect(outcomes.filter((outcome) => outcome.ok)).toHaveLength(1);
    expect(outcomes.filter((outcome) => !outcome.ok)).toEqual([REFUSED]);
  });

  test("changing only a name's case keeps its category", async () => {
    const { item } = await addRow({
      ...groceries,
      section: "VARIABLE",
      label: "groceries",
    });

    await updateItem({ itemId: item.id, label: "Groceries" });

    const saved = await prisma.budgetItem.findUniqueOrThrow({
      where: { id: item.id },
    });
    expect(saved).toMatchObject({
      label: "Groceries",
      categoryId: item.categoryId,
    });
  });

  // Rows from before categories existed carry a name and no link.
  test("an old unlinked row still saves its budget when the name is taken", async () => {
    const { item } = await addRow({
      ...groceries,
      section: "VARIABLE",
      label: "Groceries",
    });
    const old = await prisma.budgetItem.create({
      data: {
        periodId: item.periodId,
        type: "EXPENSE",
        section: "VARIABLE",
        label: "Groceries",
      },
    });

    expect((await updateItem({ itemId: old.id, budget: 30 })).ok).toBe(true);

    const saved = await prisma.budgetItem.findUniqueOrThrow({
      where: { id: old.id },
    });
    expect([Number(saved.budget), saved.categoryId]).toEqual([30, null]);
  });
});

// The harm: one month's "Insurance" sits in Variable and the rest in Fixed, or
// the move forks a second category that splits the spending.
describe("moving a row to another section", () => {
  const insurance = async (month: number, section: "FIXED" | "VARIABLE") =>
    (
      await addRow({
        year: 2026,
        month,
        type: "EXPENSE",
        section,
        label: "Insurance",
        budget: 40,
      })
    ).item;

  const sections = async () =>
    (
      await prisma.budgetItem.findMany({
        where: { deletedAt: null },
        orderBy: [{ period: { startDate: "asc" } }, { createdAt: "asc" }],
        include: { linkedCategory: { select: { section: true } } },
      })
    ).map((row) => [row.section, row.linkedCategory?.section]);

  test("moves its category, and the category's rows in every other month", async () => {
    await insurance(8, "FIXED");
    const row = await insurance(9, "FIXED");

    expect(
      await updateItem({ itemId: row.id, section: "VARIABLE" }),
    ).toMatchObject({ ok: true, item: { section: "VARIABLE" } });

    expect(await sections()).toEqual([
      ["VARIABLE", "VARIABLE"],
      ["VARIABLE", "VARIABLE"],
    ]);
    expect(await prisma.category.count()).toBe(1);
  });

  test("onto a name that section has is refused and changes nothing", async () => {
    await insurance(8, "VARIABLE");
    await insurance(8, "FIXED");
    const row = await insurance(9, "FIXED");

    expect(await updateItem({ itemId: row.id, section: "VARIABLE" })).toEqual({
      ok: false,
      reason: "Insurance is already in Variable",
    });

    expect(await sections()).toEqual([
      ["VARIABLE", "VARIABLE"],
      ["FIXED", "FIXED"],
      ["FIXED", "FIXED"],
    ]);
  });
});
