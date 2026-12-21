import { TEST_USER_ID } from "@test/support/helpers";
import type { ReactElement } from "react";
import TransactionsPage from "@/app/(app)/transactions/page";
import { buildAccountData } from "@/lib/accounts/creation";
import { prisma } from "@/lib/prisma";
import type { LedgerPage } from "@/lib/transactions/ledger";

// The page's first message tells a user with no transactions how to start.
// The harm either way round: a new user told "Every transaction is approved",
// or a user with a full ledger told to import their first statement because
// the search they typed matched nothing.

const open = async (searchParams: Record<string, string> = {}) => {
  const { isLedgerEmpty, page } = (
    (await TransactionsPage({
      searchParams: Promise.resolve(searchParams),
    })) as ReactElement<{ isLedgerEmpty: boolean; page: LedgerPage }>
  ).props;
  return { isLedgerEmpty, rowsShown: page.total };
};

async function oneTransaction(deletedAt: Date | null = null) {
  const account = await prisma.account.create({
    data: {
      userId: TEST_USER_ID,
      name: "Monzo",
      ...buildAccountData({ type: "CURRENT_ACCOUNT" }),
    },
  });
  await prisma.transaction.create({
    data: {
      userId: TEST_USER_ID,
      accountId: account.id,
      date: new Date("2026-10-05"),
      amount: -12,
      description: "Tesco",
      deletedAt,
    },
  });
}

describe("whether the ledger is empty", () => {
  test("it is for a user who has never added a transaction", async () => {
    expect(await open()).toEqual({ isLedgerEmpty: true, rowsShown: 0 });
  });

  test("it is not once there is one", async () => {
    await oneTransaction();

    expect(await open()).toEqual({ isLedgerEmpty: false, rowsShown: 1 });
  });

  test("a search or filter that matches nothing does not make it so", async () => {
    await oneTransaction();

    expect(await open({ q: "no such shop" })).toEqual({
      isLedgerEmpty: false,
      rowsShown: 0,
    });
    expect(await open({ from: "2020-01-01", to: "2020-01-31" })).toEqual({
      isLedgerEmpty: false,
      rowsShown: 0,
    });
  });

  // An undone import leaves its rows behind, soft-deleted. The ledger shows
  // none of them, so there is nothing to call approved.
  test("it is again once the only import is undone", async () => {
    await oneTransaction(new Date());

    expect(await open()).toEqual({ isLedgerEmpty: true, rowsShown: 0 });
  });
});
