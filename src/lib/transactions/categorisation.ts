// A transaction's categorisation: what its category cell holds. It may point
// at a Category, which is shared and unchanged by it; the categorisation
// belongs to the transaction, stored across five of its columns. A write of a
// whole state goes through toColumns (a new row, or the AI's own writes) or
// toTag (the user's, which leave aiNoFitAt to the AI), so the rules that keep
// the columns consistent live here. Pure and client-safe: the ledger's Undo
// predicts the server's writes with these same functions. See GLOSSARY.md.

import type { Prisma, Transaction } from "@prisma/client";

export type Categorisation =
  // No category and no transfer. `noFitAt` is when the AI last found no
  // category that fits (ADR-005).
  | { kind: "none"; noFitAt: Date | null }
  // A suggested category the user has not approved yet.
  | { kind: "pencilled"; categoryId: string; by: "memory" | "ai" }
  // A category the user chose or approved. The columns cannot tell the two
  // apart; they only remember whether the AI suggested it first.
  | { kind: "approved"; categoryId: string; suggestedByAi: boolean }
  | { kind: "transfer"; accountId: string };

export type CategorisationColumns = Pick<
  Transaction,
  | "categoryId"
  | "transferAccountId"
  | "isCategoryConfirmed"
  | "isCategorySuggestedByAi"
  | "aiNoFitAt"
>;

/** The four columns the ledger's rows carry: all but aiNoFitAt. */
export type CategorisationTag = Omit<CategorisationColumns, "aiNoFitAt">;

export const clear = (): Categorisation => ({ kind: "none", noFitAt: null });

export const noFit = (at: Date): Categorisation => ({
  kind: "none",
  noFitAt: at,
});

/** The user picked a category, or none with null. */
export const choose = (categoryId: string | null): Categorisation =>
  categoryId === null
    ? clear()
    : { kind: "approved", categoryId, suggestedByAi: false };

export const markTransfer = (accountId: string): Categorisation => ({
  kind: "transfer",
  accountId,
});

export const pencil = (
  categoryId: string,
  by: "memory" | "ai",
): Categorisation => ({ kind: "pencilled", categoryId, by });

/** The user agreed with a pencil. Anything else has nothing to approve. */
export function approve(current: Categorisation): Categorisation {
  if (current.kind !== "pencilled") return current;
  return {
    kind: "approved",
    categoryId: current.categoryId,
    suggestedByAi: current.by === "ai",
  };
}

/** An approval taken back: the category goes back to pencil. */
export function withdraw(current: Categorisation): Categorisation {
  if (current.kind !== "approved") return current;
  return pencil(current.categoryId, current.suggestedByAi ? "ai" : "memory");
}

export function fromColumns(row: CategorisationColumns): Categorisation {
  // The ledger shows a row holding both as the transfer, so it is one.
  if (row.transferAccountId !== null)
    return markTransfer(row.transferAccountId);
  if (row.categoryId === null) return { kind: "none", noFitAt: row.aiNoFitAt };
  if (!row.isCategoryConfirmed) {
    return pencil(
      row.categoryId,
      row.isCategorySuggestedByAi ? "ai" : "memory",
    );
  }
  return {
    kind: "approved",
    categoryId: row.categoryId,
    suggestedByAi: row.isCategorySuggestedByAi,
  };
}

/** All five columns: for a new row, and for the AI's writes, which own aiNoFitAt. */
export function toColumns(c: Categorisation): CategorisationColumns {
  const empty = {
    categoryId: null,
    transferAccountId: null,
    isCategoryConfirmed: true,
    isCategorySuggestedByAi: false,
    aiNoFitAt: null,
  };
  switch (c.kind) {
    case "none":
      return { ...empty, aiNoFitAt: c.noFitAt };
    case "pencilled":
      return {
        ...empty,
        categoryId: c.categoryId,
        isCategoryConfirmed: false,
        isCategorySuggestedByAi: c.by === "ai",
      };
    case "approved":
      return {
        ...empty,
        categoryId: c.categoryId,
        isCategorySuggestedByAi: c.suggestedByAi,
      };
    case "transfer":
      return { ...empty, transferAccountId: c.accountId };
    default: {
      const unreachable: never = c;
      return unreachable;
    }
  }
}

/** A ledger row's tag as a categorisation; the ledger never has aiNoFitAt. */
export const fromTag = (tag: CategorisationTag): Categorisation =>
  fromColumns({ ...tag, aiNoFitAt: null });

/**
 * The four columns a user's write sets. It leaves aiNoFitAt alone, so filing
 * a row and undoing it keeps the AI's no-fit mark and the next import does
 * not pay to ask about that merchant again.
 */
export function toTag(c: Categorisation): CategorisationTag {
  const {
    categoryId,
    transferAccountId,
    isCategoryConfirmed,
    isCategorySuggestedByAi,
  } = toColumns(c);
  return {
    categoryId,
    transferAccountId,
    isCategoryConfirmed,
    isCategorySuggestedByAi,
  };
}

/**
 * Whether category memory may learn from it: an approval, or memory's own
 * pencil. An unapproved AI guess is the AI's, not the user's filing (ADR-005).
 */
export const isLearnable = (c: Categorisation): boolean =>
  c.kind === "approved" || (c.kind === "pencilled" && c.by === "memory");

/** isLearnable as a query. Keep the two in step. */
export const LEARNABLE_WHERE = {
  categoryId: { not: null },
  transferAccountId: null,
  NOT: { isCategorySuggestedByAi: true, isCategoryConfirmed: false },
} satisfies Prisma.TransactionWhereInput;

/**
 * Filed under a category, so it counts toward that category's budget Actual:
 * pencilled or approved. A pencil counts too; the sheet marks it, the Actual
 * does not wait for it.
 */
export const isFiledUnderCategory = (c: Categorisation): boolean =>
  c.kind === "pencilled" || c.kind === "approved";

/**
 * isFiledUnderCategory as a query. Keep the two in step. A row holding a
 * category and a transfer is a transfer (fromColumns), so it is not filed.
 */
export const FILED_UNDER_CATEGORY_WHERE = {
  categoryId: { not: null },
  transferAccountId: null,
} satisfies Prisma.TransactionWhereInput;

export const isEmpty = (c: Categorisation): boolean => c.kind === "none";

/** isEmpty as a query. Keep the two in step. */
export const EMPTY_WHERE = {
  categoryId: null,
  transferAccountId: null,
} satisfies Prisma.TransactionWhereInput;

/**
 * approve(), or withdraw() when `approved` is false, as one write over many
 * rows: the rows it changes, and the one column it moves. Each row keeps its
 * own category and AI flag, which one write for all of them cannot spell out.
 */
export const approvalWrite = (approved: boolean) =>
  ({
    where: {
      categoryId: { not: null },
      transferAccountId: null,
      isCategoryConfirmed: !approved,
    },
    data: { isCategoryConfirmed: approved },
  }) satisfies {
    where: Prisma.TransactionWhereInput;
    data: Prisma.TransactionUpdateManyMutationInput;
  };
