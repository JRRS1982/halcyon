// Each query in the categorisation module must pick exactly the rows its
// predicate does. If one drifts, category memory learns from an AI guess the
// user never approved, the AI writes over a row the user already filed,
// Approve changes a row that has nothing to approve, or a budget Actual
// counts a transfer as spending.
import { TEST_USER_ID } from "@test/support/helpers";
import { buildAccountData } from "@/lib/accounts/creation";
import { prisma } from "@/lib/prisma";
import {
  approvalWrite,
  approve,
  type CategorisationColumns,
  EMPTY_WHERE,
  FILED_UNDER_CATEGORY_WHERE,
  fromColumns,
  isEmpty,
  isFiledUnderCategory,
  isLearnable,
  LEARNABLE_WHERE,
  withdraw,
} from "@/lib/transactions/categorisation";

const AT = new Date("2026-12-01T10:00:00.000Z");

// Every mix of the five columns that differs in a way any query reads.
const combinations = (
  categoryId: string,
  accountId: string,
): CategorisationColumns[] =>
  [null, categoryId].flatMap((cat) =>
    [null, accountId].flatMap((transfer) =>
      [true, false].flatMap((isConfirmed) =>
        [true, false].flatMap((isAi) =>
          [null, AT].map((noFitAt) => ({
            categoryId: cat,
            transferAccountId: transfer,
            isCategoryConfirmed: isConfirmed,
            isCategorySuggestedByAi: isAi,
            aiNoFitAt: noFitAt,
          })),
        ),
      ),
    ),
  );

const seedEveryCombination = async () => {
  const current = await prisma.account.create({
    data: {
      userId: TEST_USER_ID,
      name: "Current",
      ...buildAccountData({ type: "CURRENT_ACCOUNT" }),
    },
  });
  const savings = await prisma.account.create({
    data: {
      userId: TEST_USER_ID,
      name: "Savings",
      ...buildAccountData({ type: "SAVINGS" }),
    },
  });
  const food = await prisma.category.create({
    data: {
      userId: TEST_USER_ID,
      label: "Food",
      type: "EXPENSE",
      section: "VARIABLE",
    },
  });
  return Promise.all(
    combinations(food.id, savings.id).map(async (columns) => {
      const row = await prisma.transaction.create({
        data: {
          userId: TEST_USER_ID,
          accountId: current.id,
          date: new Date("2026-11-28"),
          amount: -10,
          description: "TESCO STORES",
          ...columns,
        },
      });
      return { id: row.id, categorisation: fromColumns(columns) };
    }),
  );
};

const idsMatching = async (where: object) =>
  (
    await prisma.transaction.findMany({
      where: { userId: TEST_USER_ID, ...where },
      select: { id: true },
    })
  )
    .map((row) => row.id)
    .sort();

describe("categorisation queries (integration)", () => {
  test("LEARNABLE_WHERE picks exactly the learnable rows", async () => {
    const rows = await seedEveryCombination();

    expect(await idsMatching(LEARNABLE_WHERE)).toEqual(
      rows
        .filter((row) => isLearnable(row.categorisation))
        .map((row) => row.id)
        .sort(),
    );
  });

  test("EMPTY_WHERE picks exactly the empty rows", async () => {
    const rows = await seedEveryCombination();

    expect(await idsMatching(EMPTY_WHERE)).toEqual(
      rows
        .filter((row) => isEmpty(row.categorisation))
        .map((row) => row.id)
        .sort(),
    );
  });

  test("FILED_UNDER_CATEGORY_WHERE picks exactly the filed rows", async () => {
    const rows = await seedEveryCombination();

    expect(await idsMatching(FILED_UNDER_CATEGORY_WHERE)).toEqual(
      rows
        .filter((row) => isFiledUnderCategory(row.categorisation))
        .map((row) => row.id)
        .sort(),
    );
  });

  test.each([
    ["approve", true, approve],
    ["withdraw", false, withdraw],
  ] as const)(
    "approvalWrite(%s) changes exactly the rows %s changes, as it does",
    async (_name, approved, transition) => {
      const rows = await seedEveryCombination();
      const { where, data } = approvalWrite(approved);

      const changes = rows.filter(
        (row) =>
          transition(row.categorisation).kind !== row.categorisation.kind,
      );
      expect(await idsMatching(where)).toEqual(
        changes.map((row) => row.id).sort(),
      );

      await prisma.transaction.updateMany({
        where: { userId: TEST_USER_ID, ...where },
        data,
      });
      const after = await prisma.transaction.findMany({
        where: { id: { in: rows.map((row) => row.id) } },
      });
      for (const row of rows) {
        const stored = after.find((s) => s.id === row.id);
        expect(stored && fromColumns(stored)).toEqual(
          transition(row.categorisation),
        );
      }
    },
  );
});
