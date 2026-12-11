// An AI suggestion is a pencilled category marked as the AI's (ADR-005). If
// the mark is handled wrong, a user's unapproved AI guess becomes "how you
// filed it last time" for the next import, a category the user chose keeps
// claiming to be the AI's, or Undo drops the mark.

import { TEST_USER_ID } from "@test/support/helpers";
import {
  bulkSetTransactionCategory,
  bulkSetTransactionTransfer,
  restoreRows,
  setCategoryApproval,
  setTransactionCategory,
  suggestCategory,
} from "@/app/(app)/transactions/actions";
import { buildAccountData } from "@/lib/accounts/creation";
import { prisma } from "@/lib/prisma";
import { choose } from "@/lib/transactions/categorisation";
import { recordChanges } from "@/lib/transactions/categoryUndo";

const account = (name: string) =>
  prisma.account.create({
    data: {
      userId: TEST_USER_ID,
      name,
      ...buildAccountData({ type: "CURRENT_ACCOUNT" }),
    },
  });

const category = (label: string) =>
  prisma.category.create({
    data: { userId: TEST_USER_ID, type: "EXPENSE", section: "VARIABLE", label },
  });

const aiRow = (
  accountId: string,
  categoryId: string,
  description = "NEWSHOP 1",
) =>
  prisma.transaction.create({
    data: {
      userId: TEST_USER_ID,
      accountId,
      date: new Date("2026-11-28"),
      amount: -12.5,
      description,
      categoryId,
      isCategoryConfirmed: false,
      isCategorySuggestedByAi: true,
    },
  });

const stored = (id: string) =>
  prisma.transaction.findUniqueOrThrow({
    where: { id },
    select: {
      categoryId: true,
      transferAccountId: true,
      isCategoryConfirmed: true,
      isCategorySuggestedByAi: true,
    },
  });

describe("AI-suggested rows (integration)", () => {
  test("memory skips an unapproved AI suggestion, and learns it once approved", async () => {
    const current = await account("Current");
    const shops = await category("Shopping");
    const tx = await aiRow(current.id, shops.id);

    await expect(
      suggestCategory({ description: "NEWSHOP 12" }),
    ).resolves.toEqual({ categoryId: null });

    await setCategoryApproval({ transactionIds: [tx.id], approved: true });

    await expect(
      suggestCategory({ description: "NEWSHOP 12" }),
    ).resolves.toEqual({ categoryId: shops.id });
  });

  test("approving keeps the AI mark", async () => {
    const current = await account("Current");
    const shops = await category("Shopping");
    const tx = await aiRow(current.id, shops.id);

    await setCategoryApproval({ transactionIds: [tx.id], approved: true });

    expect(await stored(tx.id)).toMatchObject({
      isCategoryConfirmed: true,
      isCategorySuggestedByAi: true,
    });
  });

  test("choosing a category clears the AI mark", async () => {
    const current = await account("Current");
    const shops = await category("Shopping");
    const food = await category("Eating out");
    const one = await aiRow(current.id, shops.id);
    const two = await aiRow(current.id, shops.id);

    await setTransactionCategory({
      transactionId: one.id,
      categoryId: food.id,
    });
    await bulkSetTransactionCategory({
      transactionIds: [two.id],
      categoryId: food.id,
    });

    for (const id of [one.id, two.id]) {
      expect(await stored(id)).toMatchObject({
        categoryId: food.id,
        isCategoryConfirmed: true,
        isCategorySuggestedByAi: false,
      });
    }
  });

  test("marking a row as a transfer clears the AI mark", async () => {
    const current = await account("Current");
    const savings = await account("Savings");
    const shops = await category("Shopping");
    const tx = await aiRow(current.id, shops.id);

    await bulkSetTransactionTransfer({
      transactionIds: [tx.id],
      accountId: savings.id,
    });

    expect(await stored(tx.id)).toMatchObject({
      categoryId: null,
      transferAccountId: savings.id,
      isCategorySuggestedByAi: false,
    });
  });

  test("Undo after re-filing an AI row puts the AI pencil back", async () => {
    const current = await account("Current");
    const shops = await category("Shopping");
    const food = await category("Eating out");
    const tx = await aiRow(current.id, shops.id);
    const changes = recordChanges(
      [{ id: tx.id, ...(await stored(tx.id)) }],
      choose(food.id),
    );

    await setTransactionCategory({ transactionId: tx.id, categoryId: food.id });
    const result = await restoreRows({ rows: changes });

    expect(result.restored).toEqual([tx.id]);
    expect(await stored(tx.id)).toEqual({
      categoryId: shops.id,
      transferAccountId: null,
      isCategoryConfirmed: false,
      isCategorySuggestedByAi: true,
    });
  });
});
