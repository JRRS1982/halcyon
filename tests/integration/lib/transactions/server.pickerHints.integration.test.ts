// If this is wrong, a user opening the ledger's category picker sees the
// wrong merchant suggestion or a "Recent" group of categories they never
// chose (pencilled imports, deleted categories, or someone else's picks).
import { TEST_USER_ID } from "@test/support/helpers";
import { buildAccountData } from "@/lib/accounts/creation";
import { prisma } from "@/lib/prisma";
import { getPickerHints } from "@/lib/transactions/server";

const OTHER_USER_ID = "00000000-0000-0000-0000-0000000000bb";

const seed = async (userId = TEST_USER_ID) => {
  const account = await prisma.account.create({
    data: {
      userId,
      name: "Current",
      ...buildAccountData({ type: "CURRENT_ACCOUNT" }),
    },
  });
  const category = (label: string) =>
    prisma.category.create({
      data: { userId, label, type: "EXPENSE", section: "VARIABLE" },
    });
  const filed = (
    description: string,
    categoryId: string,
    date: string,
    isCategoryConfirmed = true,
  ) =>
    prisma.transaction.create({
      data: {
        userId,
        accountId: account.id,
        description,
        amount: -10,
        date: new Date(date),
        categoryId,
        isCategoryConfirmed,
      },
    });
  return { category, filed };
};

describe("getPickerHints (integration)", () => {
  test("suggests the category a merchant was last filed under, with that date", async () => {
    const { category, filed } = await seed();
    const groceries = await category("Groceries");
    const household = await category("Household");
    await filed("TESCO STORES 1111", groceries.id, "2026-09-01");
    await filed("TESCO STORES 2222", household.id, "2026-10-28");

    const { suggestions } = await getPickerHints(TEST_USER_ID, [
      "TESCO STORES 9999",
      "BRAND NEW PLACE",
    ]);

    expect(suggestions).toEqual({
      "tesco stores": { categoryId: household.id, lastFiled: "2026-10-28" },
    });
  });

  test("recent picks are the latest distinct confirmed categories, newest first", async () => {
    const { category, filed } = await seed();
    const [a, b, c, d] = await Promise.all(
      ["A", "B", "C", "D"].map((label) => category(label)),
    );
    // updatedAt follows write order, so these are written oldest pick first.
    for (const [cat, n] of [
      [a, 1],
      [b, 2],
      [a, 3],
      [c, 4],
      [d, 5],
    ] as const) {
      await filed(`Shop ${n}`, cat.id, "2026-10-01");
    }

    const { recentIds } = await getPickerHints(TEST_USER_ID, []);

    expect(recentIds).toEqual([d.id, c.id, a.id, b.id]);
  });

  test("pencilled rows, deleted categories and other users' picks are not recent", async () => {
    const { category, filed } = await seed();
    const kept = await category("Kept");
    const pencilled = await category("Pencilled");
    const deleted = await category("Deleted");
    await filed("Shop 1", kept.id, "2026-10-01");
    await filed("Shop 2", pencilled.id, "2026-10-01", false);
    await filed("Shop 3", deleted.id, "2026-10-01");
    await prisma.category.update({
      where: { id: deleted.id },
      data: { deletedAt: new Date() },
    });
    await prisma.user.create({
      data: { id: OTHER_USER_ID },
    });
    const other = await seed(OTHER_USER_ID);
    const theirs = await other.category("Theirs");
    await other.filed("Shop 4", theirs.id, "2026-10-01");

    const { recentIds } = await getPickerHints(TEST_USER_ID, []);

    expect(recentIds).toEqual([kept.id]);
  });
});
