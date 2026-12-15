import type { Category, Prisma } from "@prisma/client";
import { assertRoom } from "@/lib/limits/ceilings";
import { categoryLimitError, MAX_CATEGORIES_PER_USER } from "./limits";
import { categoryKey, cleanLabel } from "./normalize";

// The only place in the app that creates a Category.
//
// There were four create sites and one of them checked the cap. That is the
// shape of every cap defect this codebase has had: the ceiling is written once
// and enforced wherever someone remembered, so the constant reads like a rule
// while most of the paths walk past it. A guard that depends on being called
// is not a guard, so this function owns the create and
// tests/unit/createSites.test.ts fails the build on a raw `category.create`
// anywhere else.
//
// Structural delegate rather than Prisma's generated type: the same function
// has to serve both `prisma` and a `$transaction` client, and the two do not
// unify. Mirrors PlanRowDelegate in plan/limits.ts.
export type CategoryDelegate = {
  // deletedAt optional so the same delegate serves both counts: omitted means
  // every row, including tombstones.
  count(args: { where: { userId: string; deletedAt?: null } }): Promise<number>;
  findMany(args: {
    where: Pick<Category, "userId" | "type" | "section"> & { deletedAt: null };
  }): Promise<Category[]>;
  createManyAndReturn(args: {
    data: Prisma.CategoryUncheckedCreateInput[];
    skipDuplicates: true;
  }): Promise<Category[]>;
};

/**
 * Creates a category, or returns null when the section already has one of that
 * name. The database decides (Category_user_type_section_name_live), so two
 * requests at once cannot both create it; ON CONFLICT DO NOTHING rather than a
 * caught error, because an error would end the caller's transaction.
 */
export async function createCategoryWithinCap(
  db: CategoryDelegate,
  data: Prisma.CategoryUncheckedCreateInput,
): Promise<Category | null> {
  // Two ceilings. The live one is what the user meets: deleting a category is
  // a soft delete so historical budget actuals still compute, and counting the
  // tombstones there would let a few rounds of tidying up lock the list for
  // good. That makes it a display ceiling, which is exactly why the second,
  // tombstone-inclusive one has to exist — without it, create/delete looped
  // forever behind a number that never moved.
  await assertRoom({
    countLive: () =>
      db.count({ where: { userId: data.userId, deletedAt: null } }),
    countStored: () => db.count({ where: { userId: data.userId } }),
    liveMax: MAX_CATEGORIES_PER_USER,
    liveError: categoryLimitError,
  });

  const [created] = await db.createManyAndReturn({
    data: [{ ...data, label: cleanLabel(data.label) }],
    skipDuplicates: true,
  });
  return created ?? null;
}

/**
 * The user's live category of this type, section and name, created if there is
 * none. The same name in another section is a different category.
 */
export async function findOrCreateCategory(
  db: CategoryDelegate,
  data: Prisma.CategoryUncheckedCreateInput,
): Promise<Category> {
  const { userId, type, section, label } = data;
  const find = async () =>
    (
      await db.findMany({ where: { userId, type, section, deletedAt: null } })
    ).find((c) => categoryKey(c.label) === categoryKey(label));

  const category =
    (await find()) ??
    (await createCategoryWithinCap(db, data)) ??
    // Another request created it between the two.
    (await find());
  if (!category) throw new Error("Category could not be created");
  return category;
}
