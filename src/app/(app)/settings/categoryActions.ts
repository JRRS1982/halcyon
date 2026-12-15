"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUserId } from "@/lib/auth/requireUserId";
import { categorySectionSchema } from "@/lib/budget/schemas";
import { createCategoryWithinCap } from "@/lib/categories/createWithinCap";
import { planItemMerge } from "@/lib/categories/merge";
import { alreadyInSection, moveCategory } from "@/lib/categories/move";
import { cleanLabel } from "@/lib/categories/normalize";
import { sectionFor } from "@/lib/categories/sections";
import { isUniqueViolation } from "@/lib/db/uniqueViolation";
import { prisma } from "@/lib/prisma";

// Categories are managed in Settings and exist regardless of the transactions
// feature, so these gate on auth only (not requireTransactionsEnabled).
// Budget + dashboard read categories/actuals; settings renders the list.
function revalidateAll() {
  revalidatePath("/settings");
  revalidatePath("/budget");
  revalidatePath("/transactions");
  revalidatePath("/dashboard");
}

const upsertSchema = z.object({
  label: z.string().trim().min(1).max(120),
  type: z.enum(["INCOME", "EXPENSE"]),
  section: categorySectionSchema,
});

// A refusal comes back as a value: a thrown message is replaced by Next in
// production, so the user would never read it.
export type CategoryOutcome = { ok: true } | { ok: false; reason: string };

export async function createManagedCategory(
  input: z.input<typeof upsertSchema>,
): Promise<CategoryOutcome> {
  const userId = await requireUserId("/settings");
  const { label, type, section } = upsertSchema.parse(input);

  const created = await createCategoryWithinCap(prisma.category, {
    userId,
    label,
    type,
    section: sectionFor(type, section),
  });
  if (!created) return alreadyInSection(label, section);
  revalidateAll();
  return { ok: true };
}

const updateSchema = upsertSchema.extend({ categoryId: z.string().uuid() });

// A change of section takes the category's budget rows with it in every month;
// see moveCategory.
export async function updateCategory(
  input: z.input<typeof updateSchema>,
): Promise<CategoryOutcome> {
  const userId = await requireUserId("/settings");
  const { categoryId, label, type, section } = updateSchema.parse(input);
  const owned = await prisma.category.findFirst({
    where: { id: categoryId, userId, deletedAt: null },
    select: { id: true },
  });
  if (!owned) throw new Error("Category not found");

  try {
    await prisma.$transaction((tx) =>
      moveCategory(tx, owned.id, {
        label: cleanLabel(label),
        type,
        section: sectionFor(type, section),
      }),
    );
  } catch (error) {
    if (isUniqueViolation(error)) return alreadyInSection(label, section);
    throw error;
  }
  revalidateAll();
  return { ok: true };
}

const idSchema = z.object({ categoryId: z.string().uuid() });

// Soft-delete: removed from pickers + the list, but transactions keep their
// link so historical budget actuals still compute.
export async function deleteCategory(
  input: z.input<typeof idSchema>,
): Promise<CategoryOutcome> {
  const userId = await requireUserId("/settings");
  const { categoryId } = idSchema.parse(input);
  const result = await prisma.category.updateMany({
    where: { id: categoryId, userId, deletedAt: null },
    data: { deletedAt: new Date() },
  });
  if (result.count === 0) throw new Error("Category not found");
  revalidateAll();
  return { ok: true };
}

const mergeSchema = z.object({
  sourceId: z.string().uuid(),
  survivorId: z.string().uuid(),
});

// Folds `source` into `survivor`: repoint its transactions and budget rows,
// combining budgets where both have a row in the same month (see planItemMerge),
// then soft-delete the source. Runs in one transaction.
export async function mergeCategories(
  input: z.input<typeof mergeSchema>,
): Promise<CategoryOutcome> {
  const userId = await requireUserId("/settings");
  const { sourceId, survivorId } = mergeSchema.parse(input);
  if (sourceId === survivorId) {
    throw new Error("Choose a different category to merge into");
  }

  const [source, survivor] = await Promise.all([
    prisma.category.findFirst({
      where: { id: sourceId, userId, deletedAt: null },
      select: { id: true },
    }),
    prisma.category.findFirst({
      where: { id: survivorId, userId, deletedAt: null },
      select: { id: true, type: true, section: true },
    }),
  ]);
  if (!source || !survivor) throw new Error("Category not found");

  const [sourceItems, survivorItems] = await Promise.all([
    prisma.budgetItem.findMany({
      where: { categoryId: sourceId, deletedAt: null },
      select: { id: true, periodId: true, budget: true },
    }),
    prisma.budgetItem.findMany({
      where: { categoryId: survivorId, deletedAt: null },
      select: { id: true, periodId: true },
    }),
  ]);

  const survivorByPeriod: Record<string, string> = {};
  for (const item of survivorItems) survivorByPeriod[item.periodId] = item.id;

  const plan = planItemMerge(
    sourceItems.map((i) => ({
      id: i.id,
      periodId: i.periodId,
      budget: Number(i.budget),
    })),
    survivorByPeriod,
  );

  const now = new Date();
  try {
    await prisma.$transaction([
      prisma.transaction.updateMany({
        where: { userId, categoryId: sourceId },
        data: { categoryId: survivorId },
      }),
      ...(plan.repointIds.length > 0
        ? [
            prisma.budgetItem.updateMany({
              where: { id: { in: plan.repointIds } },
              // A row sits in its category's section; see moveCategory.
              data: {
                categoryId: survivorId,
                type: survivor.type,
                section: survivor.section,
              },
            }),
          ]
        : []),
      ...plan.combine.map((c) =>
        prisma.budgetItem.update({
          where: { id: c.survivorItemId },
          data: { budget: { increment: c.addBudget } },
        }),
      ),
      ...(plan.deleteIds.length > 0
        ? [
            prisma.budgetItem.updateMany({
              where: { id: { in: plan.deleteIds } },
              data: { deletedAt: now },
            }),
          ]
        : []),
      prisma.category.update({
        where: { id: sourceId },
        data: { deletedAt: now },
      }),
    ]);
  } catch (error) {
    // The survivor gained a row in one of these months after they were read:
    // the budget page adds one for any category with spending.
    if (isUniqueViolation(error)) {
      return {
        ok: false,
        reason: "The budget changed during the merge. Try again.",
      };
    }
    throw error;
  }

  revalidateAll();
  return { ok: true };
}
