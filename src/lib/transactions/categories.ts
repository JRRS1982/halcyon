// The user's categories and their filing history: what every place that files
// a row under a category reads first — the ledger page and its picker, the
// import and "write a line" actions, the AI run — and the list Settings edits.

import "server-only";

import { findOrCreateCategory } from "@/lib/categories/createWithinCap";
import { categoryKey, cleanLabel } from "@/lib/categories/normalize";
import { sectionLabel } from "@/lib/categories/sections";
import { prisma } from "@/lib/prisma";
import { LEARNABLE_WHERE } from "./categorisation";
import { type HistoryRow, MEMORY_WINDOW } from "./memory";

export type LedgerCategory = {
  id: string;
  label: string;
  type: "INCOME" | "EXPENSE";
  // Human label of the budget section the category sits in (e.g. "Variable").
  section: string;
};

// Returns the user's categories, lazily provisioning them from existing budget
// line items the first time (when none exist yet). This is the one-time
// backfill described in the spec: distinct (type, section, normalized-label)
// sets across all BudgetItems become Category rows, and one item per month is
// linked to each so budget actuals can later roll up by categoryId. Idempotent —
// once any category exists it's a plain read.
export async function getOrProvisionCategories(
  userId: string,
): Promise<LedgerCategory[]> {
  const existing = await prisma.category.findMany({
    // Categories are never transfers or repayments — those key on accounts,
    // not categories — so this excludes the widened ItemType members that
    // can never actually appear on a Category row.
    where: { userId, deletedAt: null, type: { in: ["INCOME", "EXPENSE"] } },
    orderBy: [{ type: "asc" }, { sortOrder: "asc" }, { label: "asc" }],
    select: {
      id: true,
      label: true,
      type: true,
      section: true,
    },
  });
  if (existing.length > 0) {
    return existing.flatMap((c) => {
      // The query's `where` already excludes anything but INCOME/EXPENSE,
      // but ItemType is shared with BudgetItem, so the
      // Prisma-generated type for `c.type` is still the full enum. This
      // narrows it back down without a cast; unreachable in practice.
      if (c.type !== "INCOME" && c.type !== "EXPENSE") return [];
      return [
        {
          id: c.id,
          label: c.label,
          type: c.type,
          section: sectionLabel(c.section),
        },
      ];
    });
  }

  const items = await prisma.budgetItem.findMany({
    // Categories are never transfers or repayments, so this backfill —
    // which mints a Category per distinct BudgetItem (type, section, label) —
    // only ever considers the item types a Category can actually hold.
    where: {
      period: { userId },
      deletedAt: null,
      type: { in: ["INCOME", "EXPENSE"] },
    },
    // A month may hold a name twice, and only one row can carry the category:
    // the one with the larger budget, then the older.
    orderBy: [{ budget: "desc" }, { createdAt: "asc" }, { id: "asc" }],
    select: {
      id: true,
      periodId: true,
      type: true,
      section: true,
      label: true,
    },
  });

  type Group = {
    type: "INCOME" | "EXPENSE";
    section: NonNullable<(typeof items)[number]["section"]>;
    label: string;
    itemIdByPeriod: Map<string, string>;
  };
  const groups = new Map<string, Group>();
  for (const item of items) {
    if (!item.label.trim()) continue;
    // Narrows the same way as the `existing` query above: the `where`
    // filter already excludes anything but INCOME/EXPENSE, but the
    // Prisma-generated type for `item.type` is still the full ItemType.
    if (item.type !== "INCOME" && item.type !== "EXPENSE") continue;
    // The DB check constraint (BudgetItem_section_matches_type) guarantees
    // an INCOME/EXPENSE row always carries a section; null here would be
    // corrupt data, not a case to silently seed a category for.
    if (item.section === null) continue;
    const key = `${item.type}::${item.section}::${categoryKey(item.label)}`;
    const group = groups.get(key) ?? {
      type: item.type,
      section: item.section,
      label: cleanLabel(item.label),
      itemIdByPeriod: new Map<string, string>(),
    };
    if (!group.itemIdByPeriod.has(item.periodId)) {
      group.itemIdByPeriod.set(item.periodId, item.id);
    }
    groups.set(key, group);
  }

  const groupList = Array.from(groups.values());

  const created: LedgerCategory[] = [];
  for (const [i, group] of groupList.entries()) {
    const category = await findOrCreateCategory(prisma.category, {
      userId,
      type: group.type,
      section: group.section,
      label: group.label,
      sortOrder: i,
    });
    await prisma.budgetItem.updateMany({
      where: { id: { in: [...group.itemIdByPeriod.values()] } },
      data: { categoryId: category.id },
    });
    created.push({
      id: category.id,
      label: category.label,
      // group.type (not category.type): the value we asked Prisma to write
      // is already narrowed to "INCOME" | "EXPENSE"; category.type comes
      // back typed as the full ItemType because that's the Category
      // model's column type, regardless of what was written.
      type: group.type,
      section: sectionLabel(group.section),
    });
  }

  created.sort(
    (a, b) => a.type.localeCompare(b.type) || a.label.localeCompare(b.label),
  );
  return created;
}

// The user's most recent categorised rows, as the category memory reads them:
// live rows in live categories only, so a deleted category is never offered
// back. Shared by import, the "write a line" box and the ledger's picker,
// which also takes its recent picks from it (see pickerHints).
export async function loadCategoryHistory(
  userId: string,
): Promise<HistoryRow[]> {
  const history = await prisma.transaction.findMany({
    where: {
      userId,
      deletedAt: null,
      category: { deletedAt: null },
      // Never an AI guess the user has not approved (ADR-005).
      ...LEARNABLE_WHERE,
    },
    orderBy: { date: "desc" },
    take: MEMORY_WINDOW,
    select: {
      description: true,
      categoryId: true,
      date: true,
      updatedAt: true,
      isCategoryConfirmed: true,
    },
  });
  return history.flatMap(({ categoryId, updatedAt, ...row }) =>
    categoryId ? [{ ...row, categoryId, filedAt: updatedAt }] : [],
  );
}
