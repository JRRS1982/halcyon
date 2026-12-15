import { TEST_USER_ID } from "@test/support/helpers";
import {
  createManagedCategory,
  deleteCategory,
  mergeCategories,
  updateCategory,
} from "@/app/(app)/settings/categoryActions";
import { buildAccountData } from "@/lib/accounts/creation";
import { prisma } from "@/lib/prisma";

const makeCategory = (label: string) =>
  prisma.category.create({
    data: {
      userId: TEST_USER_ID,
      type: "EXPENSE",
      section: "VARIABLE",
      label,
    },
  });

const makePeriod = (startDate: Date) =>
  prisma.financialPeriod.create({
    data: {
      userId: TEST_USER_ID,
      granularity: "MONTH",
      startDate,
      endDate: startDate,
      label: "Period",
    },
  });

const makeItem = (periodId: string, categoryId: string, budget: number) =>
  prisma.budgetItem.create({
    data: {
      periodId,
      categoryId,
      type: "EXPENSE",
      section: "VARIABLE",
      label: "x",
      budget,
    },
  });

describe("mergeCategories (integration)", () => {
  test("repoints transactions, combines same-period budgets, retires source", async () => {
    const survivor = await makeCategory("Groceries");
    const source = await makeCategory("Grocries");
    const period = await makePeriod(new Date("2026-03-01"));
    await makeItem(period.id, survivor.id, 100);
    const srcItem = await makeItem(period.id, source.id, 40);

    const account = await prisma.account.create({
      data: {
        userId: TEST_USER_ID,
        name: "Current",
        ...buildAccountData({ type: "CURRENT_ACCOUNT" }),
      },
    });
    const tx = await prisma.transaction.create({
      data: {
        userId: TEST_USER_ID,
        accountId: account.id,
        categoryId: source.id,
        date: new Date("2026-03-05"),
        amount: -25,
        description: "Tesco",
      },
    });

    await mergeCategories({ sourceId: source.id, survivorId: survivor.id });

    const movedTx = await prisma.transaction.findUnique({
      where: { id: tx.id },
    });
    expect(movedTx?.categoryId).toBe(survivor.id);

    const survivorItem = await prisma.budgetItem.findFirst({
      where: { categoryId: survivor.id, periodId: period.id, deletedAt: null },
    });
    expect(Number(survivorItem?.budget)).toBe(140);

    const removedItem = await prisma.budgetItem.findUnique({
      where: { id: srcItem.id },
    });
    expect(removedItem?.deletedAt).not.toBeNull();

    const removedCategory = await prisma.category.findUnique({
      where: { id: source.id },
    });
    expect(removedCategory?.deletedAt).not.toBeNull();
  });

  test("repoints budget rows in periods the survivor has no row in", async () => {
    const survivor = await makeCategory("Groceries");
    const source = await makeCategory("Grocries");
    const period = await makePeriod(new Date("2026-04-01"));
    const srcItem = await makeItem(period.id, source.id, 30);

    await mergeCategories({ sourceId: source.id, survivorId: survivor.id });

    const moved = await prisma.budgetItem.findUnique({
      where: { id: srcItem.id },
    });
    expect(moved?.categoryId).toBe(survivor.id);
    expect(moved?.deletedAt).toBeNull();
  });
});

// The harm: two categories the user cannot tell apart, with their spending
// split between them.
describe("one category per name and section (integration)", () => {
  const groceries = {
    label: "Groceries",
    type: "EXPENSE",
    section: "VARIABLE",
  } as const;
  const REFUSED = { ok: false, reason: "Groceries is already in Variable" };

  test("creating a name its section has is refused, whatever its case", async () => {
    await makeCategory("groceries");

    expect(await createManagedCategory(groceries)).toEqual(REFUSED);
    expect(
      await createManagedCategory({ ...groceries, section: "FIXED" }),
    ).toEqual({ ok: true });
  });

  test("a deleted category's name can be used again", async () => {
    const category = await makeCategory("Groceries");
    await deleteCategory({ categoryId: category.id });

    expect(await createManagedCategory(groceries)).toEqual({ ok: true });
  });

  test("renaming onto a name its section has is refused and changes nothing", async () => {
    await makeCategory("Groceries");
    const food = await makeCategory("Food");

    expect(await updateCategory({ ...groceries, categoryId: food.id })).toEqual(
      REFUSED,
    );
    expect(
      (await prisma.category.findUniqueOrThrow({ where: { id: food.id } }))
        .label,
    ).toBe("Food");
  });
});

// The harm: a section's subtotal leaves out, or keeps, spending the user moved,
// or a refused move leaves half the months in the wrong section.
describe("moving a category to another section (integration)", () => {
  const rowsOf = async (categoryId: string) =>
    (
      await prisma.budgetItem.findMany({
        where: { categoryId },
        orderBy: { period: { startDate: "asc" } },
      })
    ).map((row) => [row.type, row.section, Number(row.budget), row.notes]);

  async function insuranceInTwoMonths() {
    const insurance = await makeCategory("Insurance");
    const past = await makePeriod(new Date("2025-02-01"));
    const current = await makePeriod(new Date("2026-03-01"));
    await makeItem(past.id, insurance.id, 40);
    const row = await makeItem(current.id, insurance.id, 45);
    await prisma.budgetItem.update({
      where: { id: row.id },
      data: { notes: "renews in May" },
    });
    return { insurance, current };
  }

  test("takes its budget rows in every month, amounts and notes as they were", async () => {
    const { insurance, current } = await insuranceInTwoMonths();
    const food = await makeCategory("Food");
    await makeItem(current.id, food.id, 300);

    expect(
      await updateCategory({
        categoryId: insurance.id,
        label: "Insurance",
        type: "EXPENSE",
        section: "FIXED",
      }),
    ).toEqual({ ok: true });

    expect(await rowsOf(insurance.id)).toEqual([
      ["EXPENSE", "FIXED", 40, null],
      ["EXPENSE", "FIXED", 45, "renews in May"],
    ]);
    expect(await rowsOf(food.id)).toEqual([["EXPENSE", "VARIABLE", 300, null]]);
  });

  test("onto a name that section has is refused, and changes nothing in any month", async () => {
    const { insurance } = await insuranceInTwoMonths();
    await createManagedCategory({
      label: "insurance",
      type: "EXPENSE",
      section: "FIXED",
    });

    expect(
      await updateCategory({
        categoryId: insurance.id,
        label: "Insurance",
        type: "EXPENSE",
        section: "FIXED",
      }),
    ).toEqual({ ok: false, reason: "Insurance is already in Fixed" });

    const { section } = await prisma.category.findUniqueOrThrow({
      where: { id: insurance.id },
    });
    expect(section).toBe("VARIABLE");
    expect(await rowsOf(insurance.id)).toEqual([
      ["EXPENSE", "VARIABLE", 40, null],
      ["EXPENSE", "VARIABLE", 45, "renews in May"],
    ]);
  });

  test("across to income takes the rows to income as well", async () => {
    const { insurance } = await insuranceInTwoMonths();

    await updateCategory({
      categoryId: insurance.id,
      label: "Insurance",
      type: "INCOME",
      section: "OTHER",
    });

    expect(await rowsOf(insurance.id)).toEqual([
      ["INCOME", "OTHER", 40, null],
      ["INCOME", "OTHER", 45, "renews in May"],
    ]);
  });

  test("merging into a category in another section moves the rows there", async () => {
    const { insurance } = await insuranceInTwoMonths();
    const cover = await prisma.category.create({
      data: {
        userId: TEST_USER_ID,
        type: "EXPENSE",
        section: "FIXED",
        label: "Cover",
      },
    });

    await mergeCategories({ sourceId: insurance.id, survivorId: cover.id });

    expect(await rowsOf(cover.id)).toEqual([
      ["EXPENSE", "FIXED", 40, null],
      ["EXPENSE", "FIXED", 45, "renews in May"],
    ]);
  });
});
