// If this is wrong, a user opening the ledger's category picker sees the
// wrong merchant suggestion or a "Recent" group of categories they never
// chose (pencilled imports, deleted categories, or someone else's picks).
import { TEST_USER_ID } from "@test/support/helpers";
import { buildAccountData } from "@/lib/accounts/creation";
import { prisma } from "@/lib/prisma";
import { loadCategoryHistory } from "@/lib/transactions/categories";
import { pickerHints } from "@/lib/transactions/memory";

const hintsFor = async (descriptions: string[] = []) =>
  pickerHints(await loadCategoryHistory(TEST_USER_ID), descriptions);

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
  // Filed on its own transaction date unless `filedAt` says otherwise.
  const filed = (
    description: string,
    categoryId: string,
    date: string,
    isCategoryConfirmed = true,
    filedAt = date,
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
        updatedAt: new Date(filedAt),
      },
    });
  return { category, filed };
};

describe("loadCategoryHistory feeding the picker (integration)", () => {
  test("suggests the category a merchant was last filed under, with that date", async () => {
    const { category, filed } = await seed();
    const groceries = await category("Groceries");
    const household = await category("Household");
    await filed("TESCO STORES 1111", groceries.id, "2026-09-01");
    await filed("TESCO STORES 2222", household.id, "2026-10-28");

    const { suggestions } = await hintsFor([
      "TESCO STORES 9999",
      "BRAND NEW PLACE",
    ]);

    expect(suggestions).toEqual({
      "tesco stores": { categoryId: household.id, lastFiled: "2026-10-28" },
    });
  });

  test("a correction to an older row is the suggestion, dated when it was made", async () => {
    const { category, filed } = await seed();
    const groceries = await category("Groceries");
    const eatingOut = await category("Eating out");
    await filed("TESCO STORES 2222", eatingOut.id, "2026-10-01");
    await filed(
      "TESCO STORES 1111",
      groceries.id,
      "2026-09-01",
      true,
      "2026-10-20",
    );

    const { suggestions } = await hintsFor(["TESCO STORES 9999"]);

    expect(suggestions).toEqual({
      "tesco stores": { categoryId: groceries.id, lastFiled: "2026-10-20" },
    });
  });

  test("recent picks follow transaction dates, not when a row was last edited", async () => {
    const { category, filed } = await seed();
    const older = await category("Older");
    const newer = await category("Newer");
    const newerRow = await filed("Shop 1", newer.id, "2026-10-05");
    await filed("Shop 2", older.id, "2026-10-01");
    // A later edit to the newer row (a note) must not reorder the picks.
    await prisma.transaction.update({
      where: { id: newerRow.id },
      data: { note: "edited" },
    });
    await prisma.transaction.updateMany({
      where: { categoryId: older.id },
      data: { note: "edited last" },
    });

    const { recentIds } = await hintsFor();

    expect(recentIds).toEqual([newer.id, older.id]);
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

    const { recentIds } = await hintsFor();

    expect(recentIds).toEqual([kept.id]);
  });
});
