import { TEST_USER_ID } from "@test/support/helpers";
import { revalidatePath } from "next/cache";
import { createAccount } from "@/app/(app)/balance/accountActions";
import { copyBalancePeriodFrom } from "@/app/(app)/balance/actions";
import {
  commitImport,
  saveBalanceAfterImport,
} from "@/app/(app)/transactions/actions";
import { monthRangeFor } from "@/lib/budget/period";
import { prisma } from "@/lib/prisma";

// The balance asked for straight after an import. If this is wrong, the figure
// a user types lands in the wrong month, makes a second row for the month, or
// replaces a value they were never shown.

const mapping = {
  dateColumn: 0,
  descriptionColumn: 1,
  amountColumn: 2,
  dateFormat: "YMD" as const,
  hasHeader: true,
};

const march = [
  ["date", "desc", "amount"],
  ["2026-03-02", "Tesco", "-10"],
  ["2026-03-28", "Shell", "-50"],
  ["2026-02-27", "Rent", "-900"],
];

const importInto = (account: { accountId: string } | { name: string }) =>
  commitImport({
    accountId: "accountId" in account ? account.accountId : null,
    newAccountName: "name" in account ? account.name : null,
    rows: march,
    mapping,
    skipIndexes: [],
  });

const addAccount = (type: "CURRENT_ACCOUNT" | "CREDIT_CARD", value = 800) =>
  createAccount({
    year: 2026,
    month: 1,
    name: type === "CREDIT_CARD" ? "Barclaycard" : "Current",
    type,
    section: "CURRENT",
    value,
    canImportTransactions: true,
    terms: {},
    mortgage: null,
  });

// Every row the account holds for March 2026, tombstones included.
const marchValues = (accountId: string) =>
  prisma.balanceItem.findMany({
    where: {
      accountId,
      period: {
        userId: TEST_USER_ID,
        startDate: monthRangeFor(2026, 2).startDate,
      },
    },
    select: { value: true, carriedOver: true, deletedAt: true },
  });

describe("balance after an import (integration)", () => {
  test("the import asks about the month of the newest row it wrote", async () => {
    const res = await importInto({ name: "Current" });

    const account = await prisma.account.findFirstOrThrow({
      where: { userId: TEST_USER_ID },
    });
    expect(res.balancePrompt).toEqual({
      accountId: account.id,
      kind: "ASSET",
      year: 2026,
      month: 2,
      existing: null,
    });
  });

  test("a skipped row does not set the month", async () => {
    const res = await commitImport({
      accountId: null,
      newAccountName: "Current",
      rows: [...march, ["2026-04-01", "Pot transfer", "25"]],
      mapping,
      skipIndexes: [3],
    });

    expect(res).toMatchObject({
      imported: 3,
      skipped: 1,
      balancePrompt: { year: 2026, month: 2 },
    });
  });

  test("an import that writes no rows asks nothing", async () => {
    const res = await commitImport({
      accountId: null,
      newAccountName: "Current",
      rows: march,
      mapping,
      skipIndexes: [0, 1, 2],
    });

    expect(res).toMatchObject({ imported: 0, balancePrompt: null });
  });

  test("saving records the value for an account the import created, and refreshes the pages that show it", async () => {
    const { balancePrompt } = await importInto({ name: "Current" });
    if (!balancePrompt) throw new Error("expected a balance prompt");
    jest.mocked(revalidatePath).mockClear();

    const outcome = await saveBalanceAfterImport({
      accountId: balancePrompt.accountId,
      year: balancePrompt.year,
      month: balancePrompt.month,
      value: 1250.5,
    });

    expect(outcome).toEqual({ ok: true });
    const rows = await marchValues(balancePrompt.accountId);
    expect(rows).toHaveLength(1);
    expect(Number(rows[0]?.value)).toBe(1250.5);
    expect(rows[0]).toMatchObject({ carriedOver: false, deletedAt: null });
    expect(jest.mocked(revalidatePath).mock.calls.flat().sort()).toEqual([
      "/balance",
      "/dashboard",
    ]);
  });

  test("a value the month already holds comes back with the import, and saving replaces it in place", async () => {
    const { accountId } = await addAccount("CURRENT_ACCOUNT");
    await saveBalanceAfterImport({
      accountId,
      year: 2026,
      month: 2,
      value: 900,
    });

    const { balancePrompt } = await importInto({ accountId });

    expect(balancePrompt?.existing).toEqual({
      value: 900,
      isCarriedOver: false,
    });
    // The import itself wrote nothing to Balance.
    expect((await marchValues(accountId)).map((r) => Number(r.value))).toEqual([
      900,
    ]);

    await saveBalanceAfterImport({
      accountId,
      year: 2026,
      month: 2,
      value: 1000,
    });

    const rows = await marchValues(accountId);
    expect(rows).toHaveLength(1);
    expect(Number(rows[0]?.value)).toBe(1000);
  });

  test("a value copied from an earlier month comes back as carried over, and saving confirms it", async () => {
    const { accountId, periodId } = await addAccount("CURRENT_ACCOUNT", 800);
    await copyBalancePeriodFrom({
      sourcePeriodId: periodId,
      targetYear: 2026,
      targetMonth: 2,
    });

    const { balancePrompt } = await importInto({ accountId });

    expect(balancePrompt?.existing).toEqual({
      value: 800,
      isCarriedOver: true,
    });

    await saveBalanceAfterImport({
      accountId,
      year: 2026,
      month: 2,
      value: 800,
    });

    expect(await marchValues(accountId)).toEqual([
      expect.objectContaining({ carriedOver: false, deletedAt: null }),
    ]);
  });

  test("a liability account is asked as one", async () => {
    const { accountId } = await addAccount("CREDIT_CARD");

    const { balancePrompt } = await importInto({ accountId });

    expect(balancePrompt).toMatchObject({ accountId, kind: "LIABILITY" });
  });

  test("an account archived since the import is refused in words, and nothing is written", async () => {
    const { balancePrompt } = await importInto({ name: "Current" });
    if (!balancePrompt) throw new Error("expected a balance prompt");
    await prisma.account.update({
      where: { id: balancePrompt.accountId },
      data: { deletedAt: new Date() },
    });

    const outcome = await saveBalanceAfterImport({
      accountId: balancePrompt.accountId,
      year: 2026,
      month: 2,
      value: 1250,
    });

    expect(outcome).toEqual({
      ok: false,
      reason:
        "That account has been archived or deleted, so its balance cannot be saved.",
    });
    expect(await marchValues(balancePrompt.accountId)).toEqual([]);
  });

  test("another user's account is refused the same way", async () => {
    const other = await prisma.user.create({
      data: { id: "00000000-0000-0000-0000-0000000000bb" },
    });
    const theirs = await prisma.account.create({
      data: {
        userId: other.id,
        name: "Theirs",
        type: "CURRENT_ACCOUNT",
        section: "CURRENT",
      },
    });

    const outcome = await saveBalanceAfterImport({
      accountId: theirs.id,
      year: 2026,
      month: 2,
      value: 1250,
    });

    expect(outcome.ok).toBe(false);
    expect(await prisma.balanceItem.count()).toBe(0);
  });

  test("an amount that is not held to the penny is rejected before anything is written", async () => {
    const { balancePrompt } = await importInto({ name: "Current" });
    if (!balancePrompt) throw new Error("expected a balance prompt");

    await expect(
      saveBalanceAfterImport({
        accountId: balancePrompt.accountId,
        year: 2026,
        month: 2,
        value: 1250.555,
      }),
    ).rejects.toThrow();
    expect(await marchValues(balancePrompt.accountId)).toEqual([]);
  });
});
