// The Undo after a category change in the ledger. If restoreRows is wrong, a
// user's Undo leaves the row changed, puts it back as something it never was,
// overwrites a change made since, or reaches another user's rows.

import { TEST_USER_ID } from "@test/support/helpers";
import {
  bulkSetTransactionCategory,
  restoreRows,
  setTransactionCategory,
  setTransactionTransfer,
} from "@/app/(app)/transactions/actions";
import { buildAccountData } from "@/lib/accounts/creation";
import { prisma } from "@/lib/prisma";
import { choose, markTransfer, toTag } from "@/lib/transactions/categorisation";
import type { RowChange } from "@/lib/transactions/categoryUndo";

const OTHER_USER = "00000000-0000-0000-0000-0000000000bb";

const account = (name: string, userId = TEST_USER_ID) =>
  prisma.account.create({
    data: { userId, name, ...buildAccountData({ type: "CURRENT_ACCOUNT" }) },
  });

const category = (label: string, userId = TEST_USER_ID) =>
  prisma.category.create({
    data: { userId, type: "EXPENSE", section: "VARIABLE", label },
  });

const row = (
  accountId: string,
  data: {
    userId?: string;
    categoryId?: string | null;
    transferAccountId?: string | null;
    isCategoryConfirmed?: boolean;
    aiNoFitAt?: Date | null;
  } = {},
) =>
  prisma.transaction.create({
    data: {
      userId: data.userId ?? TEST_USER_ID,
      accountId,
      date: new Date("2026-11-28"),
      amount: -64.2,
      description: "TESCO STORES 3021",
      categoryId: data.categoryId ?? null,
      transferAccountId: data.transferAccountId ?? null,
      isCategoryConfirmed: data.isCategoryConfirmed ?? true,
      aiNoFitAt: data.aiNoFitAt ?? null,
    },
  });

// What a row's category cell holds, as stored.
const tagOf = async (id: string) => {
  const stored = await prisma.transaction.findUniqueOrThrow({ where: { id } });
  return {
    categoryId: stored.categoryId,
    transferAccountId: stored.transferAccountId,
    isCategoryConfirmed: stored.isCategoryConfirmed,
    isCategorySuggestedByAi: stored.isCategorySuggestedByAi,
  };
};

describe("restoreRows (integration)", () => {
  test("puts a pencilled category back in pencil", async () => {
    const current = await account("Current");
    const eating = await category("Eating out");
    const groceries = await category("Groceries");
    const tx = await row(current.id, {
      categoryId: eating.id,
      isCategoryConfirmed: false,
    });
    const before = await tagOf(tx.id);
    await setTransactionCategory({
      transactionId: tx.id,
      categoryId: groceries.id,
    });

    const result = await restoreRows({
      rows: [{ id: tx.id, before, after: toTag(choose(groceries.id)) }],
    });

    expect(result).toEqual({ restored: [tx.id], skipped: [] });
    expect(await tagOf(tx.id)).toEqual({
      categoryId: eating.id,
      transferAccountId: null,
      isCategoryConfirmed: false,
      isCategorySuggestedByAi: false,
    });
  });

  test("puts a transfer back", async () => {
    const current = await account("Current");
    const savings = await account("Savings");
    const groceries = await category("Groceries");
    const tx = await row(current.id, { transferAccountId: savings.id });
    await setTransactionCategory({
      transactionId: tx.id,
      categoryId: groceries.id,
    });

    await restoreRows({
      rows: [
        {
          id: tx.id,
          before: toTag(markTransfer(savings.id)),
          after: toTag(choose(groceries.id)),
        },
      ],
    });

    expect(await tagOf(tx.id)).toEqual(toTag(markTransfer(savings.id)));
  });

  test("puts a row marked as a transfer back to uncategorised", async () => {
    const current = await account("Current");
    const savings = await account("Savings");
    const tx = await row(current.id);
    await setTransactionTransfer({
      transactionId: tx.id,
      accountId: savings.id,
    });

    await restoreRows({
      rows: [
        {
          id: tx.id,
          before: toTag(choose(null)),
          after: toTag(markTransfer(savings.id)),
        },
      ],
    });

    expect(await tagOf(tx.id)).toEqual(toTag(choose(null)));
  });

  // If this fails, filing a row the AI found no fit for and undoing it makes
  // the next import pay to ask the AI about that merchant again.
  test("keeps the AI's no-fit mark through filing a row and undoing it", async () => {
    const current = await account("Current");
    const groceries = await category("Groceries");
    const noFitAt = new Date("2026-12-01T09:00:00.000Z");
    const tx = await row(current.id, { aiNoFitAt: noFitAt });
    await setTransactionCategory({
      transactionId: tx.id,
      categoryId: groceries.id,
    });

    await restoreRows({
      rows: [
        {
          id: tx.id,
          before: toTag(choose(null)),
          after: toTag(choose(groceries.id)),
        },
      ],
    });

    const stored = await prisma.transaction.findUniqueOrThrow({
      where: { id: tx.id },
    });
    expect(stored.categoryId).toBeNull();
    expect(stored.aiNoFitAt).toEqual(noFitAt);
  });

  test("puts back a category deleted since: the row held it", async () => {
    const current = await account("Current");
    const old = await category("Old");
    const groceries = await category("Groceries");
    const tx = await row(current.id, { categoryId: old.id });
    await setTransactionCategory({
      transactionId: tx.id,
      categoryId: groceries.id,
    });
    await prisma.category.update({
      where: { id: old.id },
      data: { deletedAt: new Date() },
    });

    const { restored } = await restoreRows({
      rows: [
        {
          id: tx.id,
          before: toTag(choose(old.id)),
          after: toTag(choose(groceries.id)),
        },
      ],
    });

    expect(restored).toEqual([tx.id]);
    expect((await tagOf(tx.id)).categoryId).toBe(old.id);
  });

  test("a row changed since keeps its newer change and is reported skipped", async () => {
    const current = await account("Current");
    const groceries = await category("Groceries");
    const bills = await category("Bills");
    const [kept, back] = [await row(current.id), await row(current.id)];
    await bulkSetTransactionCategory({
      transactionIds: [kept.id, back.id],
      categoryId: groceries.id,
    });
    // Another tab re-files one of them before Undo is pressed.
    await setTransactionCategory({
      transactionId: kept.id,
      categoryId: bills.id,
    });

    const changes: RowChange[] = [kept, back].map(({ id }) => ({
      id,
      before: toTag(choose(null)),
      after: toTag(choose(groceries.id)),
    }));
    const result = await restoreRows({ rows: changes });

    expect(result).toEqual({ restored: [back.id], skipped: [kept.id] });
    expect((await tagOf(kept.id)).categoryId).toBe(bills.id);
    expect((await tagOf(back.id)).categoryId).toBeNull();
  });

  test("refuses another user's row and leaves it as it is", async () => {
    await prisma.user.create({ data: { id: OTHER_USER } });
    const theirs = await account("Theirs", OTHER_USER);
    const theirCategory = await category("Groceries", OTHER_USER);
    const tx = await row(theirs.id, {
      userId: OTHER_USER,
      categoryId: theirCategory.id,
    });

    const result = await restoreRows({
      rows: [
        {
          id: tx.id,
          before: toTag(choose(null)),
          after: toTag(choose(theirCategory.id)),
        },
      ],
    });

    expect(result).toEqual({ restored: [], skipped: [tx.id] });
    expect((await tagOf(tx.id)).categoryId).toBe(theirCategory.id);
  });

  test("refuses to put back a category that is not the user's", async () => {
    await prisma.user.create({ data: { id: OTHER_USER } });
    const theirCategory = await category("Theirs", OTHER_USER);
    const current = await account("Current");
    const groceries = await category("Groceries");
    const tx = await row(current.id, { categoryId: groceries.id });

    const result = await restoreRows({
      rows: [
        {
          id: tx.id,
          before: toTag(choose(theirCategory.id)),
          after: toTag(choose(groceries.id)),
        },
      ],
    });

    expect(result.skipped).toEqual([tx.id]);
    expect((await tagOf(tx.id)).categoryId).toBe(groceries.id);
  });

  test("refuses to put back a transfer to an archived account", async () => {
    const current = await account("Current");
    const closed = await account("Closed");
    await prisma.account.update({
      where: { id: closed.id },
      data: { deletedAt: new Date() },
    });
    const groceries = await category("Groceries");
    const tx = await row(current.id, { categoryId: groceries.id });

    const result = await restoreRows({
      rows: [
        {
          id: tx.id,
          before: toTag(markTransfer(closed.id)),
          after: toTag(choose(groceries.id)),
        },
      ],
    });

    expect(result.skipped).toEqual([tx.id]);
    expect((await tagOf(tx.id)).categoryId).toBe(groceries.id);
  });
});
