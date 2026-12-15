import type { AccountType } from "@prisma/client";
import { addRow } from "@test/support/budget";
import { TEST_USER_ID } from "@test/support/helpers";
import { createItemForMonth, deleteItem } from "@/app/(app)/budget/actions";
import { buildAccountData } from "@/lib/accounts/creation";
import { prisma } from "@/lib/prisma";

// `accountId` arrives from the client, and per ADR-002 the server-side Prisma
// role bypasses RLS — the action's own `userId` filter is the only fence there
// is. These tests pin both halves of it: the account must belong to the caller,
// and its kind must match the row's type.
//
// The signed-in user is fixed by the mocked Supabase client in
// tests/integration/setup.ts (there is no `asUser` helper), so the cross-tenant
// case seeds a *second, real* user and gives them a real, correctly-kinded
// account — a test that passed because the id didn't exist would prove nothing.

const OTHER_USER_ID = "00000000-0000-0000-0000-0000000000bb";

const seedOtherUser = () => prisma.user.create({ data: { id: OTHER_USER_ID } });

const createAccount = (userId: string, name: string, type: AccountType) =>
  prisma.account.create({
    data: { userId, name, ...buildAccountData({ type }) },
  });

describe("createItemForMonth anchor account fence (integration)", () => {
  test("rejects an account belonging to another user", async () => {
    const other = await seedOtherUser();
    const theirAccount = await createAccount(
      other.id,
      "Their ISA",
      "STOCKS_ISA",
    );

    // Anchored to the ownership failure specifically — the kind-mismatch
    // message must not be able to satisfy it. The account is a live,
    // correctly-kinded ASSET, so were the userId filter dropped the kind branch
    // would not fire either and the row would simply be created.
    await expect(
      createItemForMonth({
        year: 2026,
        month: 2,
        type: "TRANSFER",
        label: "x",
        accountId: theirAccount.id,
        direction: "INFLOW",
      }),
    ).rejects.toThrow(/^Account not found$/);

    // Nothing was written on the caller's side either.
    expect(
      await prisma.financialPeriod.count({ where: { userId: TEST_USER_ID } }),
    ).toBe(0);
  });

  test("rejects a soft-deleted account the caller owns", async () => {
    const archived = await prisma.account.create({
      data: {
        userId: TEST_USER_ID,
        name: "Closed ISA",
        ...buildAccountData({ type: "STOCKS_ISA" }),
        deletedAt: new Date(),
      },
    });

    await expect(
      createItemForMonth({
        year: 2026,
        month: 2,
        type: "TRANSFER",
        label: "x",
        accountId: archived.id,
        direction: "INFLOW",
      }),
    ).rejects.toThrow(/account/i);
  });

  test("rejects a TRANSFER aimed at a liability", async () => {
    const debt = await createAccount(TEST_USER_ID, "Mortgage", "MORTGAGE");

    await expect(
      createItemForMonth({
        year: 2026,
        month: 2,
        type: "TRANSFER",
        label: "x",
        accountId: debt.id,
        direction: "INFLOW",
      }),
    ).rejects.toThrow(/asset/i);
  });

  test("rejects a REPAYMENT aimed at an asset", async () => {
    const isa = await createAccount(TEST_USER_ID, "ISA", "STOCKS_ISA");

    await expect(
      createItemForMonth({
        year: 2026,
        month: 2,
        type: "REPAYMENT",
        label: "x",
        accountId: isa.id,
      }),
    ).rejects.toThrow(/liability/i);
  });

  test("creates a repayment against an owned liability", async () => {
    const debt = await createAccount(TEST_USER_ID, "Mortgage", "MORTGAGE");

    const { item } = await addRow({
      year: 2026,
      month: 2,
      type: "REPAYMENT",
      label: "Mortgage",
      accountId: debt.id,
    });

    expect(item.type).toBe("REPAYMENT");
    // Reading these off the returned value also pins the client shape: tsc
    // fails here if the action stops exposing accountId/direction, which the
    // sheet needs to render the row and to sign its variance.
    expect(item.accountId).toBe(debt.id);
    expect(item.direction).toBeNull();
    expect(item.section).toBeNull();
  });

  test("creates a transfer against an owned asset, keeping its direction", async () => {
    const isa = await createAccount(TEST_USER_ID, "Vanguard ISA", "STOCKS_ISA");

    const { item } = await addRow({
      year: 2026,
      month: 2,
      type: "TRANSFER",
      label: "ISA saving",
      accountId: isa.id,
      direction: "OUTFLOW",
    });

    expect(item.type).toBe("TRANSFER");
    expect(item.accountId).toBe(isa.id);
    expect(item.direction).toBe("OUTFLOW");
    expect(item.section).toBeNull();
  });
});

// One anchored row per account per period. getTransferFlowByAccount yields one
// net per account, so two rows on the same account cannot be told apart — each
// would render the whole figure and the section would count it twice. The Add
// drawer filters the picker, but the picker is a convenience and this action is
// the boundary: it has to hold on its own.
describe("createItemForMonth one-row-per-account fence (integration)", () => {
  const addTransfer = (accountId: string, label: string, month = 2) =>
    addRow({
      year: 2026,
      month,
      type: "TRANSFER",
      label,
      accountId,
      direction: "INFLOW",
    });

  test("rejects a second live row on the same account in the same month", async () => {
    const isa = await createAccount(TEST_USER_ID, "Vanguard ISA", "STOCKS_ISA");
    await addTransfer(isa.id, "Monthly ISA contribution");

    await expect(addTransfer(isa.id, "Bonus top-up")).rejects.toThrow(
      /already has a row/,
    );

    expect(
      await prisma.budgetItem.count({
        where: { accountId: isa.id, deletedAt: null },
      }),
    ).toBe(1);
  });

  test("two adds on one account at once leave one row", async () => {
    const isa = await createAccount(TEST_USER_ID, "Vanguard ISA", "STOCKS_ISA");
    // The month exists already, so nothing but its lock makes them take turns.
    await addRow({
      year: 2026,
      month: 2,
      type: "EXPENSE",
      section: "FIXED",
      label: "Rent",
    });

    await Promise.allSettled([
      addTransfer(isa.id, "Once"),
      addTransfer(isa.id, "Twice"),
      addTransfer(isa.id, "Thrice"),
    ]);

    expect(
      await prisma.budgetItem.count({
        where: { accountId: isa.id, deletedAt: null },
      }),
    ).toBe(1);
  });

  test("rejects a repayment doubling up on a debt already budgeted", async () => {
    const debt = await createAccount(TEST_USER_ID, "Mortgage", "MORTGAGE");
    const repay = (label: string) =>
      createItemForMonth({
        year: 2026,
        month: 2,
        type: "REPAYMENT",
        label,
        accountId: debt.id,
      });
    await repay("Mortgage payment");

    await expect(repay("Overpayment")).rejects.toThrow(/already has a row/);
  });

  // The fence counts live rows only: deleting the row gives the account back,
  // which is why a unique index on (periodId, accountId) would be wrong — a
  // soft-deleted row keeps its accountId.
  test("lets the account be used again once its row is deleted", async () => {
    const isa = await createAccount(TEST_USER_ID, "Vanguard ISA", "STOCKS_ISA");
    const { item } = await addTransfer(isa.id, "Monthly ISA contribution");
    await deleteItem({ itemId: item.id });

    const { item: replacement } = await addTransfer(isa.id, "ISA saving");
    expect(replacement.accountId).toBe(isa.id);
  });

  test("fences per period, not globally — next month starts clean", async () => {
    const isa = await createAccount(TEST_USER_ID, "Vanguard ISA", "STOCKS_ISA");
    await addTransfer(isa.id, "March contribution", 2);

    const { item } = await addTransfer(isa.id, "April contribution", 3);
    expect(item.accountId).toBe(isa.id);
  });
});
