import type { Category, Prisma } from "@prisma/client";
import { cleanLabel } from "./normalize";
import { type CategorySection, sectionLabel } from "./sections";

/**
 * Saves a category and files its budget rows with it in every month, past ones
 * included: a row always sits in its category's section. The type goes too,
 * since a section belongs to one type. Amounts and notes are untouched.
 *
 * Throws a unique violation when the section already has a live category of
 * that name. Run it in a transaction, so a refusal changes nothing.
 */
export async function moveCategory(
  tx: Prisma.TransactionClient,
  id: string,
  {
    label,
    type,
    section,
  }: Pick<Category, "type" | "section"> & Partial<Pick<Category, "label">>,
): Promise<void> {
  await tx.category.update({
    where: { id },
    data: { type, section, ...(label !== undefined && { label }) },
  });
  await tx.budgetItem.updateMany({
    where: { categoryId: id, deletedAt: null, NOT: { type, section } },
    data: { type, section },
  });
}

/** The refusal for a name its section already has. */
export const alreadyInSection = (label: string, section: CategorySection) => ({
  ok: false as const,
  reason: `${cleanLabel(label)} is already in ${sectionLabel(section)}`,
});
