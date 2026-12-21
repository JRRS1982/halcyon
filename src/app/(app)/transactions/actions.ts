"use server";

import { isDeepStrictEqual } from "node:util";
import type { AccountKind, Prisma } from "@prisma/client";
import { z } from "zod";
import { kindOf } from "@/lib/accounts/accountDraft";
import { createAccountWithinCap } from "@/lib/accounts/createWithinCap";
import { buildAccountData } from "@/lib/accounts/creation";
import { findAccountNamed } from "@/lib/accounts/uniqueName";
import {
  calendarDate,
  calendarMonth,
  calendarYear,
  monthRangeFor,
} from "@/lib/budget/period";
import { categorySectionSchema } from "@/lib/budget/schemas";
import { findOrCreateCategory } from "@/lib/categories/createWithinCap";
import { cleanLabel } from "@/lib/categories/normalize";
import { sectionFor, sectionLabel } from "@/lib/categories/sections";
import { money14 } from "@/lib/money/bounds";
import { prisma } from "@/lib/prisma";
import { transactionsAction } from "@/lib/transactions/action";
import {
  type BalancePrompt,
  newestMonth,
} from "@/lib/transactions/balancePrompt";
import {
  type LedgerCategory,
  loadCategoryHistory,
} from "@/lib/transactions/categories";
import {
  approvalWrite,
  choose,
  clear,
  fromTag,
  markTransfer,
  pencil,
  toColumns,
  toTag,
} from "@/lib/transactions/categorisation";
import { transactionFingerprint } from "@/lib/transactions/dedupe";
import {
  DismissLimitError,
  dismissWithinCap,
} from "@/lib/transactions/dismissWithinCap";
import {
  type ColumnMapping,
  MAX_EXTRA_COLUMNS,
  mapRows,
} from "@/lib/transactions/import";
import {
  countedByCap,
  MAX_IMPORT_ROWS,
  MAX_PAIRS_PER_ACTION,
  MAX_TRANSACTIONS_PER_USER,
} from "@/lib/transactions/limits";
import { buildCategoryMemory, descriptionKey } from "@/lib/transactions/memory";
import {
  beforeTags,
  isMarkedAsTransfer,
  isMatch,
  type MarkedPair,
  orderedIds,
  type PairCandidate,
  type RowTag,
  snapshotOf,
  type TaggedRow,
  transferTags,
} from "@/lib/transactions/possibleTransfers";
import { upsertBalanceValue } from "../balance/actions";

const mappingSchema = z.object({
  dateColumn: z.number().int().min(0),
  amountColumn: z.number().int().min(0),
  descriptionColumn: z.number().int().min(0),
  dateFormat: z.enum(["DMY", "MDY", "YMD"]),
  hasHeader: z.boolean(),
  extraColumns: z
    .array(z.number().int().min(0))
    .max(MAX_EXTRA_COLUMNS)
    .optional(),
  fallbackDescriptionColumn: z.number().int().min(0).nullable().optional(),
});

const importSchema = z.object({
  accountId: z.string().uuid().nullable(),
  newAccountName: z.string().trim().max(120).nullable(),
  rows: z.array(z.array(z.string().max(300))).max(MAX_IMPORT_ROWS),
  mapping: mappingSchema,
});

export type ImportInput = z.input<typeof importSchema>;

const commitSchema = importSchema.extend({
  // Data-row indexes the user chose NOT to import: flagged duplicates they
  // confirmed are true re-uploads, and rows they left out (pot transfers).
  skipIndexes: z.array(z.number().int()).max(MAX_IMPORT_ROWS).default([]),
  // Shown in the reverse-import picker to identify the batch.
  fileName: z.string().trim().max(200).nullable().optional(),
});

export type CommitInput = z.input<typeof commitSchema>;

// A row flagged as a likely duplicate of an existing transaction, for the
// confirmation step.
export type DuplicateRow = {
  index: number;
  date: string;
  description: string;
  amount: number;
};

export type ImportPreview = {
  duplicates: DuplicateRow[];
  validCount: number;
  invalidCount: number;
};

export type ImportResult = {
  imported: number;
  // Valid rows the user chose not to import — duplicates and left-out rows.
  skipped: number;
  invalid: number;
  // How many imported rows were filed automatically from the user's own
  // categorisation history.
  autoCategorised: number;
  // Imported rows left with no category: what AI suggestions can work on.
  uncategorised: number;
  // The import run, so AI suggestions can be asked about just these rows.
  batchId: string | null;
  accountName: string;
  // What the step after the import asks: the account's balance for the month
  // of the newest row written. Null when no row was.
  balancePrompt: BalancePrompt | null;
};

// Resolves the target account: an existing one (ownership-checked) or a newly
// created one from the typed name. Throws if neither is usable.
async function resolveAccount(
  userId: string,
  accountId: string | null,
  newAccountName: string | null,
): Promise<{ id: string; name: string }> {
  if (accountId) {
    const existing = await prisma.account.findFirst({
      where: { id: accountId, userId, deletedAt: null },
      select: { id: true, name: true },
    });
    if (!existing) throw new Error("Account not found");
    return existing;
  }

  const name = cleanLabel(newAccountName ?? "");
  if (!name) throw new Error("An account is required to import");
  // A name typed as "new" that the user already has means that account — and
  // its transactions are what the duplicate check has to see.
  const existing = await findAccountNamed(prisma.account, userId, name);
  if (existing) return existing;
  const created = await createAccountWithinCap(prisma.account, {
    userId,
    name,
    ...buildAccountData({ type: "CURRENT_ACCOUNT" }),
  });
  return { id: created.id, name: created.name };
}

// The month the balance step asks about, with what Balance already holds for
// it, so a value there is shown before it is replaced. Read from the account
// itself, so one created by this import works like any other.
async function balancePromptFor(
  userId: string,
  accountId: string,
  dates: readonly Date[],
): Promise<BalancePrompt | null> {
  const newest = newestMonth(dates);
  if (!newest) return null;

  const { startDate } = monthRangeFor(newest.year, newest.month);
  const account = await prisma.account.findFirstOrThrow({
    where: { id: accountId, userId },
    select: {
      type: true,
      balanceItems: {
        where: {
          deletedAt: null,
          period: { userId, granularity: "MONTH", startDate },
        },
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { value: true, carriedOver: true },
      },
    },
  });
  const [held] = account.balanceItems;

  return {
    accountId,
    kind: kindOf(account.type),
    ...newest,
    existing: held
      ? { value: Number(held.value), isCarriedOver: held.carriedOver }
      : null,
  };
}

// Maps + splits the parsed CSV into importable (valid) rows and an invalid
// count. Shared by preview and commit so both see identical row indexes.
function splitRows(rows: string[][], mapping: ColumnMapping) {
  const mapped = mapRows(rows, mapping);
  const valid = mapped.filter(
    (row) => row.errors.length === 0 && row.date && row.amount !== null,
  );
  return { valid, invalidCount: mapped.length - valid.length };
}

// Step 1 of import: flags which valid rows look like duplicates of existing
// transactions in the chosen account, so the user can confirm before committing.
// A genuinely new account has nothing to match against, so flags nothing.
// Does NOT write — no account is created here.
export async function previewImport(
  input: ImportInput,
): Promise<ImportPreview> {
  return transactionsAction(input, {
    schema: importSchema,
    affects: [],
    run: async ({
      userId,
      input: { accountId, newAccountName, rows, mapping },
    }) => {
      const { valid, invalidCount } = splitRows(rows, mapping as ColumnMapping);

      const duplicates: DuplicateRow[] = [];
      // A typed new-account name that matches an existing account resolves to it
      // at commit, so the preview checks that account too.
      const account = accountId
        ? await prisma.account.findFirst({
            where: { id: accountId, userId, deletedAt: null },
            select: { id: true },
          })
        : newAccountName
          ? await findAccountNamed(prisma.account, userId, newAccountName)
          : null;
      if (account && valid.length > 0) {
        // Look only at the dates the CSV actually names, not the span between
        // its earliest and latest. A duplicate has to share a date with one of
        // these rows — the fingerprint includes the date — so the span was never
        // doing work the `in` list does not, and it loaded every transaction in
        // between. With a wide-enough CSV that is the whole ledger, in a route
        // that writes nothing and so is bounded by no cap.
        //
        // `take` is the second fence: distinct dates are bounded by
        // MAX_IMPORT_ROWS, but a single date can hold many transactions, and the
        // only thing this read feeds is a fingerprint set.
        const dates = [
          ...new Set(valid.map((row) => (row.date as Date).getTime())),
        ].map((time) => new Date(time));
        const existing = await prisma.transaction.findMany({
          where: {
            userId,
            accountId: account.id,
            deletedAt: null,
            date: { in: dates },
          },
          select: { date: true, amount: true, description: true },
          take: MAX_IMPORT_ROWS * 2,
        });
        const seen = new Set(
          existing.map((tx) =>
            transactionFingerprint({
              accountId: account.id,
              date: tx.date,
              amount: Number(tx.amount),
              description: tx.description,
            }),
          ),
        );
        for (const row of valid) {
          const fp = transactionFingerprint({
            accountId: account.id,
            date: row.date as Date,
            amount: row.amount as number,
            description: row.description,
          });
          if (seen.has(fp)) {
            duplicates.push({
              index: row.index,
              date: (row.date as Date).toISOString(),
              description: row.description,
              amount: row.amount as number,
            });
          }
        }
      }

      return { duplicates, validCount: valid.length, invalidCount };
    },
  });
}

// Step 2 of import: resolves/creates the account and inserts every valid row
// except the ones the user chose to skip (confirmed duplicates).
// How the user filed each merchant last time, rebuilt from recent history on
// every call (nothing stored) and restricted to live categories so a deleted
// one is never resurrected. Shared by import and the "write a line" box.
async function loadCategoryMemory(userId: string) {
  return buildCategoryMemory(await loadCategoryHistory(userId));
}

const suggestSchema = z.object({
  description: z.string().trim().min(1).max(200),
});

// The category this description was filed under last time, if any: the
// "write a line" box offers it in the add form, where the user confirms it.
export async function suggestCategory(
  input: z.input<typeof suggestSchema>,
): Promise<{ categoryId: string | null }> {
  return transactionsAction(input, {
    schema: suggestSchema,
    affects: [],
    run: async ({ userId, input: { description } }) => {
      const memory = await loadCategoryMemory(userId);
      return { categoryId: memory.get(descriptionKey(description)) ?? null };
    },
  });
}

export async function commitImport(input: CommitInput): Promise<ImportResult> {
  return transactionsAction(input, {
    schema: commitSchema,
    // Imported transactions change category actuals on the budget + dashboard,
    // and the ledger on this page.
    affects: ["ledger", "budgetActuals"],
    run: async ({
      userId,
      input: {
        accountId,
        newAccountName,
        rows,
        mapping,
        skipIndexes,
        fileName,
      },
    }) => {
      const account = await resolveAccount(userId, accountId, newAccountName);
      const { valid, invalidCount } = splitRows(rows, mapping as ColumnMapping);

      const skip = new Set(skipIndexes);
      const toInsert = valid.filter((row) => !skip.has(row.index));
      // Before the rows are written: if this read fails, the import stops
      // with nothing saved. After the write, a failure here would report a
      // saved import as failed.
      const balancePrompt = await balancePromptFor(
        userId,
        account.id,
        toInsert.map((row) => row.date as Date),
      );

      let autoCategorised = 0;
      let batchId: string | null = null;
      if (toInsert.length > 0) {
        // Bound the total a single user can accumulate across all imports.
        // countedByCap counts every row, tombstones included, so reversing or
        // deleting an import does NOT free room here — that is the point, since
        // both delete paths are soft and a live count let commit → reverse →
        // repeat write forever. Fails closed: if the count query throws, the
        // import does not proceed.
        const existing = await countedByCap(prisma.transaction, userId);
        if (existing + toInsert.length > MAX_TRANSACTIONS_PER_USER) {
          throw new Error(
            `Import would exceed the ${MAX_TRANSACTIONS_PER_USER.toLocaleString()} transaction limit`,
          );
        }

        // Categorisation memory: how the user filed each merchant last time.
        const memory = await loadCategoryMemory(userId);

        // The batch groups this run's rows so the whole import can be reversed —
        // and is created in the same transaction as them, so a rejected row set
        // leaves no batch behind. Separately, it would appear in the reverse
        // picker as an import the user could undo with nothing in it.
        await prisma.$transaction(async (tx) => {
          const batch = await tx.importBatch.create({
            data: { userId, accountId: account.id, fileName: fileName ?? null },
            select: { id: true },
          });
          batchId = batch.id;
          await tx.transaction.createMany({
            data: toInsert.map((row) => {
              const categoryId =
                memory.get(descriptionKey(row.description)) ?? null;
              if (categoryId) autoCategorised += 1;
              return {
                userId,
                accountId: account.id,
                importBatchId: batch.id,
                date: row.date as Date,
                amount: row.amount as number,
                description: row.description,
                // A category from memory is a suggestion: pencilled until ticked.
                ...toColumns(
                  categoryId === null ? clear() : pencil(categoryId, "memory"),
                ),
                // Kept CSV columns, keyed by header label (undefined leaves NULL).
                extra: row.extra ?? undefined,
              };
            }),
          });
        });
      }

      return {
        imported: toInsert.length,
        skipped: valid.length - toInsert.length,
        invalid: invalidCount,
        autoCategorised,
        uncategorised: toInsert.length - autoCategorised,
        batchId,
        accountName: account.name,
        balancePrompt,
      };
    },
  });
}

const balanceAfterImportSchema = z.object({
  accountId: z.string().uuid(),
  year: calendarYear,
  month: calendarMonth,
  value: money14,
});

export type BalanceSaveOutcome = { ok: true } | { ok: false; reason: string };

// The step after an import: records the account's balance for the month the
// statement ran to. The write is Balance's own upsertBalanceValue, so the two
// pages cannot disagree about what saving a value means (one live row per
// account per month, and a carried-over value confirmed by being saved). It
// is wrapped here for what Balance's own cell does not need: the pages that
// show the value are refreshed, and an account archived since the import is
// refused in words rather than with a thrown error, which Next would replace
// in production.
export async function saveBalanceAfterImport(
  input: z.input<typeof balanceAfterImportSchema>,
): Promise<BalanceSaveOutcome> {
  return transactionsAction(input, {
    schema: balanceAfterImportSchema,
    affects: ["balanceValues"],
    run: async ({ userId, input: { accountId, year, month, value } }) => {
      const account = await prisma.account.findFirst({
        where: { id: accountId, userId, deletedAt: null },
        select: { id: true },
      });
      if (!account) {
        return {
          ok: false,
          reason:
            "That account has been archived or deleted, so its balance cannot be saved.",
        };
      }
      await upsertBalanceValue({ accountId, year, month, value });
      return { ok: true };
    },
  });
}

// A reversible import run, for the reverse-import picker.
export type ImportBatchSummary = {
  id: string;
  createdAt: string;
  fileName: string | null;
  accountName: string;
  // Live (not individually deleted) transactions still in the batch.
  count: number;
};

// Recent imports that can still be reversed: not already reversed, and with at
// least one live transaction left to remove.
export async function listImportBatches(): Promise<ImportBatchSummary[]> {
  return transactionsAction(undefined, {
    schema: z.undefined(),
    affects: [],
    run: async ({ userId }) => {
      const batches = await prisma.importBatch.findMany({
        where: { userId, reversedAt: null },
        orderBy: { createdAt: "desc" },
        take: 20,
        select: {
          id: true,
          createdAt: true,
          fileName: true,
          account: { select: { name: true } },
        },
      });
      if (batches.length === 0) return [];

      const counts = await prisma.transaction.groupBy({
        by: ["importBatchId"],
        where: {
          userId,
          deletedAt: null,
          importBatchId: { in: batches.map((b) => b.id) },
        },
        _count: { _all: true },
      });
      const countFor = new Map(
        counts.map((c) => [c.importBatchId, c._count._all]),
      );

      return batches
        .map((b) => ({
          id: b.id,
          createdAt: b.createdAt.toISOString(),
          fileName: b.fileName,
          accountName: b.account.name,
          count: countFor.get(b.id) ?? 0,
        }))
        .filter((b) => b.count > 0);
    },
  });
}

const reverseSchema = z.object({ batchId: z.string().uuid() });

// Reverses one import: soft-deletes the batch's live transactions and stamps
// the batch reversedAt so it leaves the picker. Ownership-scoped throughout.
export async function reverseImport(
  input: z.input<typeof reverseSchema>,
): Promise<{ reversed: number; accountName: string }> {
  return transactionsAction(input, {
    schema: reverseSchema,
    affects: ["ledger", "budgetActuals"],
    run: async ({ userId, input: { batchId } }) => {
      const batch = await prisma.importBatch.findFirst({
        where: { id: batchId, userId, reversedAt: null },
        select: { id: true, account: { select: { name: true } } },
      });
      if (!batch) throw new Error("Import not found");

      const [result] = await prisma.$transaction([
        prisma.transaction.updateMany({
          where: { importBatchId: batchId, userId, deletedAt: null },
          data: { deletedAt: new Date() },
        }),
        dropDismissalsNaming(userId, { importBatchId: batchId }),
        prisma.importBatch.update({
          where: { id: batchId },
          data: { reversedAt: new Date() },
        }),
      ]);

      return { reversed: result.count, accountName: batch.account.name };
    },
  });
}

const setCategorySchema = z.object({
  transactionId: z.string().uuid(),
  categoryId: z.string().uuid().nullable(),
});

// Assigns (or clears) a transaction's category. Both the transaction and the
// category must belong to the signed-in user. Revalidates the budget/dashboard
// since this changes computed actuals.
export async function setTransactionCategory(
  input: z.input<typeof setCategorySchema>,
): Promise<void> {
  return transactionsAction(input, {
    schema: setCategorySchema,
    affects: ["ledger", "budgetActuals"],
    owns: ({ categoryId }) => ({ category: categoryId }),
    run: async ({ userId, input: { transactionId, categoryId } }) => {
      const result = await prisma.transaction.updateMany({
        where: { id: transactionId, userId, deletedAt: null },
        // Category and transfer are mutually exclusive — assigning (or clearing) a
        // category always clears any transfer counterparty.
        data: toTag(choose(categoryId)),
      });
      if (result.count === 0) throw new Error("Transaction not found");
    },
  });
}

const createTransactionSchema = z.object({
  accountId: z.string().uuid(),
  // A plain calendar date from the form's date input; parsed at UTC midnight
  // to match how imports store statement dates.
  date: calendarDate,
  description: z.string().trim().min(1).max(300),
  // Bank-signed, like imported rows: negative for money out, positive for
  // money in. Zero records nothing and is refused.
  amount: money14.refine((v) => v !== 0, {
    message: "Amount can't be zero",
  }),
  categoryId: z.string().uuid().nullable(),
});

export type CreateTransactionInput = z.input<typeof createTransactionSchema>;

// Quick-add: one transaction typed straight into the ledger — cash spend, a
// mid-month capture, anything that shouldn't wait for the next statement.
// Not part of any import batch, so reverse-import never touches it.
export async function createTransaction(
  input: CreateTransactionInput,
): Promise<{ id: string }> {
  return transactionsAction(input, {
    schema: createTransactionSchema,
    affects: ["ledger", "budgetActuals"],
    owns: ({ accountId, categoryId }) => ({
      account: accountId,
      category: categoryId,
    }),
    run: async ({ userId, input: parsed }) => {
      // The same per-user ceiling commitImport enforces. Quick-add is a second
      // write path into the same table, and a loop over it grows that table just
      // as effectively as a loop over the import — a cap on one route only is not
      // a cap.
      const existing = await countedByCap(prisma.transaction, userId);
      if (existing + 1 > MAX_TRANSACTIONS_PER_USER) {
        throw new Error(
          `You have reached the ${MAX_TRANSACTIONS_PER_USER.toLocaleString()} transaction limit`,
        );
      }

      const created = await prisma.transaction.create({
        data: {
          userId,
          accountId: parsed.accountId,
          date: new Date(`${parsed.date}T00:00:00.000Z`),
          amount: parsed.amount,
          description: parsed.description,
          ...toColumns(choose(parsed.categoryId)),
        },
        select: { id: true },
      });

      return created;
    },
  });
}

const setNoteSchema = z.object({
  transactionId: z.string().uuid(),
  note: z.string().trim().max(2000),
});

// Sets (or clears, when empty) a transaction's free-text note. Notes are
// human-written annotations — import metadata lives in `extra`.
export async function setTransactionNote(
  input: z.input<typeof setNoteSchema>,
): Promise<void> {
  return transactionsAction(input, {
    schema: setNoteSchema,
    affects: ["ledger"],
    run: async ({ userId, input: { transactionId, note } }) => {
      const result = await prisma.transaction.updateMany({
        where: { id: transactionId, userId, deletedAt: null },
        data: { note: note === "" ? null : note },
      });
      if (result.count === 0) throw new Error("Transaction not found");
    },
  });
}

const bulkSetCategorySchema = z.object({
  transactionIds: z.array(z.string().uuid()).min(1).max(500),
  categoryId: z.string().uuid().nullable(),
});

// Bulk form of setTransactionCategory: assigns (or clears) a category across
// many transactions at once. The ownership filter silently skips any id that
// isn't the signed-in user's. Returns how many rows actually changed.
export async function bulkSetTransactionCategory(
  input: z.input<typeof bulkSetCategorySchema>,
): Promise<{ updated: number }> {
  return transactionsAction(input, {
    schema: bulkSetCategorySchema,
    affects: ["ledger", "budgetActuals"],
    owns: ({ categoryId }) => ({ category: categoryId }),
    run: async ({ userId, input: { transactionIds, categoryId } }) => {
      const result = await prisma.transaction.updateMany({
        where: { id: { in: transactionIds }, userId, deletedAt: null },
        data: toTag(choose(categoryId)),
      });

      return { updated: result.count };
    },
  });
}

const approvalSchema = z
  .object({
    // Omitted: every suggestion the user has (approving only).
    transactionIds: z.array(z.string().uuid()).min(1).max(500).optional(),
    approved: z.boolean(),
  })
  .refine((v) => v.approved || v.transactionIds !== undefined, {
    message: "Withdrawing approval needs the rows it applies to",
  });

// Approves a row's category (the user agrees with what the import pencilled
// in, so the row stops asking to be checked) or withdraws that approval (it
// goes back to pencil). Only rows that carry a category have an approval to
// give or take; ownership-scoped like every mutation. Totals don't move, so
// only the ledger is revalidated.
export async function setCategoryApproval(
  input: z.input<typeof approvalSchema>,
): Promise<{ updated: number }> {
  return transactionsAction(input, {
    schema: approvalSchema,
    affects: ["ledger"],
    run: async ({ userId, input: { transactionIds, approved } }) => {
      const { where, data } = approvalWrite(approved);
      const result = await prisma.transaction.updateMany({
        where: {
          userId,
          deletedAt: null,
          ...where,
          ...(transactionIds ? { id: { in: transactionIds } } : {}),
        },
        data,
      });

      return { updated: result.count };
    },
  });
}

const bulkDeleteSchema = z.object({
  transactionIds: z.array(z.string().uuid()).min(1).max(500),
});

// Soft-deletes transactions in bulk: sets deletedAt so the rows drop out of
// the ledger and every computed actual. Ownership-scoped like all mutations.
export async function bulkDeleteTransactions(
  input: z.input<typeof bulkDeleteSchema>,
): Promise<{ deleted: number }> {
  return transactionsAction(input, {
    schema: bulkDeleteSchema,
    affects: ["ledger", "budgetActuals"],
    run: async ({ userId, input: { transactionIds } }) => {
      const [result] = await prisma.$transaction([
        prisma.transaction.updateMany({
          where: { id: { in: transactionIds }, userId, deletedAt: null },
          data: { deletedAt: new Date() },
        }),
        dropDismissalsNaming(userId, { id: { in: transactionIds } }),
      ]);

      return { deleted: result.count };
    },
  });
}

const bulkSetTransferSchema = z.object({
  transactionIds: z.array(z.string().uuid()).min(1).max(500),
  accountId: z.string().uuid(),
});

// Bulk form of setTransactionTransfer: tags many transactions as transfers to
// the same counterparty account. Rows that belong to the target account are
// skipped — a transfer to itself is meaningless — as is any id that isn't the
// signed-in user's. Returns how many rows actually changed so the caller can
// be honest about skips.
export async function bulkSetTransactionTransfer(
  input: z.input<typeof bulkSetTransferSchema>,
): Promise<{ updated: number }> {
  return transactionsAction(input, {
    schema: bulkSetTransferSchema,
    affects: ["ledger", "budgetActuals"],
    owns: ({ accountId }) => ({ account: accountId }),
    run: async ({ userId, input: { transactionIds, accountId } }) => {
      const result = await prisma.transaction.updateMany({
        where: {
          id: { in: transactionIds },
          userId,
          deletedAt: null,
          accountId: { not: accountId },
        },
        // Transfer and category are mutually exclusive — see setTransactionTransfer.
        data: toTag(markTransfer(accountId)),
      });

      return { updated: result.count };
    },
  });
}

const setTransferSchema = z.object({
  transactionId: z.string().uuid(),
  accountId: z.string().uuid(),
});

// Tags a transaction as a transfer to/from one of the user's own accounts: sets
// transferAccountId and clears any category (mutually exclusive). The
// counterparty must belong to the user, be active, and differ from the
// transaction's own owning account (a transfer to itself is meaningless).
export async function setTransactionTransfer(
  input: z.input<typeof setTransferSchema>,
): Promise<void> {
  return transactionsAction(input, {
    schema: setTransferSchema,
    affects: ["ledger", "budgetActuals"],
    run: async ({ userId, input: { transactionId, accountId } }) => {
      const [account, transaction] = await Promise.all([
        prisma.account.findFirst({
          where: { id: accountId, userId, deletedAt: null },
          select: { id: true },
        }),
        prisma.transaction.findFirst({
          where: { id: transactionId, userId, deletedAt: null },
          select: { accountId: true },
        }),
      ]);
      if (!account) throw new Error("Account not found");
      if (!transaction) throw new Error("Transaction not found");
      if (transaction.accountId === accountId) {
        throw new Error("A transfer must be to a different account");
      }

      await prisma.transaction.updateMany({
        where: { id: transactionId, userId, deletedAt: null },
        data: toTag(markTransfer(accountId)),
      });
    },
  });
}

const createAccountAndTransferSchema = z.object({
  transactionIds: z.array(z.string().uuid()).min(1).max(500),
  name: z.string().trim().min(1).max(120),
});

// Creates an account inline from the ledger transfer picker (when the user has
// none yet) and tags the transaction(s) as transfers to it, in one call.
//
// One action, not createAccount followed by setTransactionTransfer: the ledger
// updated optimistically between the two, so a user who navigated in that gap
// had the second request cancelled and ended up with a new account and an
// untagged transaction, having been shown the opposite. One round trip removes
// the window, and one database transaction means a failed tag leaves no
// orphaned account behind.
export async function createAccountAndTransfer(
  input: z.input<typeof createAccountAndTransferSchema>,
): Promise<{ id: string; name: string; kind: AccountKind }> {
  return transactionsAction(input, {
    schema: createAccountAndTransferSchema,
    affects: ["ledger", "accountList", "budgetActuals"],
    atomic: true,
    run: async ({ userId, input: { transactionIds, name }, tx }) => {
      // No type is picked by this flow — it's a plain "add a transfer target"
      // gesture, not the balance drawer — so it defaults to SAVINGS: a plain
      // asset, same bucket most transfer counterparties actually are. It still
      // lands in the ledger picker's Transfers group regardless of type.
      const account = await createAccountWithinCap(tx.account, {
        userId,
        name: cleanLabel(name),
        ...buildAccountData({ type: "SAVINGS" }),
      });

      // A freshly-created account can't own any existing transaction, so no
      // self-transfer check is needed here (unlike setTransactionTransfer).
      const result = await tx.transaction.updateMany({
        where: { id: { in: transactionIds }, userId, deletedAt: null },
        // Transfer and category are mutually exclusive — see setTransactionTransfer.
        data: toTag(markTransfer(account.id)),
      });
      if (result.count === 0) throw new Error("Transaction not found");

      return {
        id: account.id,
        name: account.name,
        kind: kindOf(account.type),
      };
    },
  });
}

const createAndAssignCategorySchema = z.object({
  transactionIds: z.array(z.string().uuid()).min(1).max(500),
  label: z.string().trim().min(1).max(120),
  type: z.enum(["INCOME", "EXPENSE"]),
  // The budget section this category belongs to, so it can be placed on the
  // budget.
  section: categorySectionSchema,
});

// Creates a category and assigns it to the given transaction(s), in one call.
//
// One action, not createCategory followed by setTransactionCategory: the ledger
// showed the row as categorised as soon as the first returned, so a user who
// navigated before the second landed had it cancelled — left with a category
// that exists, a transaction that was never categorised, and a screen that had
// already told them otherwise. One database transaction also means a failed
// assignment rolls the category back rather than orphaning it.
export async function createAndAssignCategory(
  input: z.input<typeof createAndAssignCategorySchema>,
): Promise<LedgerCategory> {
  return transactionsAction(input, {
    schema: createAndAssignCategorySchema,
    affects: ["ledger", "budgetActuals"],
    atomic: true,
    run: async ({
      userId,
      input: { transactionIds, label, type, section },
      tx,
    }) => {
      const resolvedSection = sectionFor(type, section);

      // A name the section already has (made in another tab, say) files the
      // rows under that category: it is what the user asked for.
      const category = await findOrCreateCategory(tx.category, {
        userId,
        label,
        type,
        section: resolvedSection,
      });

      const result = await tx.transaction.updateMany({
        where: { id: { in: transactionIds }, userId, deletedAt: null },
        // Category and transfer are mutually exclusive — see setTransactionCategory.
        data: toTag(choose(category.id)),
      });
      if (result.count === 0) throw new Error("Transaction not found");

      return {
        id: category.id,
        label: category.label,
        // type (not category.type): the value we asked Prisma to write
        // is already the schema-narrowed "INCOME" | "EXPENSE";
        // category.type comes back typed as the full ItemType because
        // that's the Category model's column type, regardless of what was
        // written.
        type,
        section: sectionLabel(resolvedSection),
      };
    },
  });
}

// ─── Possible transfers ─────────────────────────────────────────────────────
// The ledger's "Possible transfers" view acts on pairs: two rows that look
// like the two sides of one move between the user's accounts (see
// src/lib/transactions/possibleTransfers.ts).

const pairsSchema = z.object({
  pairs: z
    .array(z.object({ outId: z.string().uuid(), inId: z.string().uuid() }))
    .min(1)
    .max(MAX_PAIRS_PER_ACTION),
});

type PairsInput = z.input<typeof pairsSchema>;

// A dismissal names two rows; with one gone it can never apply again. Used in
// the same transaction as each soft delete of transactions.
function dropDismissalsNaming(
  userId: string,
  rows: Prisma.TransactionWhereInput,
) {
  return prisma.dismissedTransferPair.deleteMany({
    where: { userId, OR: [{ first: rows }, { second: rows }] },
  });
}

// The pairs' rows that are the user's and live, by id. Fenced on userId — per
// ADR-002 this is the boundary, so a pair naming anyone else's row finds
// nothing and is skipped.
async function pairRows(
  db: Prisma.TransactionClient,
  userId: string,
  pairs: { outId: string; inId: string }[],
): Promise<Map<string, PairCandidate & RowTag>> {
  const rows = await db.transaction.findMany({
    where: {
      id: { in: pairs.flatMap((pair) => [pair.outId, pair.inId]) },
      userId,
      deletedAt: null,
    },
    select: {
      id: true,
      date: true,
      amount: true,
      accountId: true,
      transferAccountId: true,
      categoryId: true,
      isCategoryConfirmed: true,
      isCategorySuggestedByAi: true,
    },
  });
  return new Map(
    rows.map((row) => [
      row.id,
      {
        ...row,
        date: row.date.toISOString().slice(0, 10),
        amount: Number(row.amount),
      },
    ]),
  );
}

// The pairs' rows, locked until the transaction ends and read after the lock.
// What is checked is then what is written: a save from another tab waits its
// turn rather than landing between the check and the write, and a pair is
// written whole or not at all. Locked in id order, so two of these cannot
// wait on each other.
async function lockedPairRows(
  tx: Prisma.TransactionClient,
  userId: string,
  pairs: { outId: string; inId: string }[],
): Promise<Map<string, PairCandidate & RowTag>> {
  const ids = pairs.flatMap((pair) => [pair.outId, pair.inId]);
  await tx.$queryRaw`
    SELECT id FROM "Transaction"
    WHERE id = ANY(${ids}::uuid[]) AND "userId" = ${userId}::uuid
    ORDER BY id
    FOR UPDATE`;
  return pairRows(tx, userId, pairs);
}

// Writes a pair's two rows, each only while it still holds what was read, and
// returns how many landed. Typed string ids only: an undefined id would drop
// the filter and tag every row the user has.
async function writePair(
  tx: Prisma.TransactionClient,
  userId: string,
  read: [TaggedRow, TaggedRow],
  next: TaggedRow[],
): Promise<number> {
  let landed = 0;
  for (const [i, { id, ...tag }] of next.entries()) {
    const was = read[i];
    if (was?.id !== id) continue;
    const { count } = await tx.transaction.updateMany({
      where: {
        id,
        userId,
        deletedAt: null,
        categoryId: was.categoryId,
        transferAccountId: was.transferAccountId,
        isCategoryConfirmed: was.isCategoryConfirmed,
      },
      data: toTag(fromTag(tag)),
    });
    landed += count;
  }
  return landed;
}

// Tags both rows of each pair as a transfer to the OTHER row's account, in
// one step: the money out of Current points at Savings and the money into
// Savings points at Current. bulkSetTransactionTransfer cannot — it points
// every row at one account and skips the rows already in it. One transaction.
//
// A pair is skipped, and counted in `skipped` so the ledger can say so, when
// its rows are not the user's, no longer match (edited since the page was
// drawn), or sit in an archived account, which nothing can be a transfer to.
//
// `marked` is each pair it tagged with what both rows held before: the
// ledger hands it back to unmarkPairsAsTransfer when an approval is withdrawn.
// It is counted from the writes, not from the checks before them.
export async function markPairsAsTransfer(
  input: PairsInput,
): Promise<{ updated: number; skipped: number; marked: MarkedPair[] }> {
  return transactionsAction(input, {
    schema: pairsSchema,
    affects: ["ledger", "budgetActuals"],
    atomic: true,
    run: async ({ userId, input: { pairs }, tx }) => {
      const rows = await lockedPairRows(tx, userId, pairs);
      const liveAccounts = new Set(
        (
          await tx.account.findMany({
            where: {
              id: { in: [...rows.values()].map((row) => row.accountId) },
              userId,
              deletedAt: null,
            },
            select: { id: true },
          })
        ).map((account) => account.id),
      );

      const written: MarkedPair[] = [];
      let landed = 0;
      for (const { outId, inId } of pairs) {
        const out = rows.get(outId);
        const into = rows.get(inId);
        if (!out || !into || !isMatch(out, into)) continue;
        if (
          !liveAccounts.has(out.accountId) ||
          !liveAccounts.has(into.accountId)
        )
          continue;
        // Transfer and category are mutually exclusive — see setTransactionTransfer.
        const count = await writePair(
          tx,
          userId,
          [out, into],
          transferTags(out, into),
        );
        landed += count;
        if (count !== 2) continue;
        written.push({
          outId: out.id,
          inId: into.id,
          // What each row held, read as what it means, so an odd stored mix
          // comes back as one unmarkPairsAsTransfer accepts.
          outBefore: toTag(fromTag(out)),
          inBefore: toTag(fromTag(into)),
        });
      }
      return {
        updated: landed,
        skipped: pairs.length - written.length,
        marked: written,
      };
    },
  });
}

const rowTagSchema = z
  .object({
    categoryId: z.string().uuid().nullable(),
    transferAccountId: z.string().uuid().nullable(),
    isCategoryConfirmed: z.boolean(),
    // Older clients never sent it; absent means not the AI's.
    isCategorySuggestedByAi: z.boolean().default(false),
  })
  // Only what some categorisation writes: a category or a transfer, not
  // both; only a category waits for approval (a row left unconfirmed without
  // one would match "To approve only" for good: nothing approves it); and
  // only a category can be the AI's.
  .refine((tag) => isDeepStrictEqual(toTag(fromTag(tag)), tag), {
    message: "Not something a row can hold",
  });

const markedPairsSchema = z.object({
  pairs: z
    .array(
      z.object({
        outId: z.string().uuid(),
        inId: z.string().uuid(),
        outBefore: rowTagSchema,
        inBefore: rowTagSchema,
      }),
    )
    .min(1)
    .max(MAX_PAIRS_PER_ACTION),
});

// Withdraws an approval: puts both rows of each pair back as they were before
// markPairsAsTransfer tagged them, in one transaction.
//
// What they were comes back from the browser, so it is checked like any other
// input. A pair is left alone, and returned in `skipped`, unless its rows are
// the user's and still marked as a transfer to each other (a row changed
// since keeps the change), and each row goes back to nothing, to a category of
// the user's, or to a transfer to another live account of the user's. The
// category may have been deleted since: the row held it, and deleted
// categories stay on the rows that had them.
//
// `restored` and `skipped` are counted from the writes, not from the checks.
export async function unmarkPairsAsTransfer(
  input: z.input<typeof markedPairsSchema>,
): Promise<{ restored: number; skipped: { outId: string; inId: string }[] }> {
  return transactionsAction(input, {
    schema: markedPairsSchema,
    affects: ["ledger", "budgetActuals"],
    atomic: true,
    run: async ({ userId, input: { pairs }, tx }) => {
      const befores = pairs.flatMap((pair) => [pair.outBefore, pair.inBefore]);
      const named = (ids: (string | null)[]) =>
        ids.filter((id): id is string => id !== null);

      const rows = await lockedPairRows(tx, userId, pairs);
      const [categories, accounts] = await Promise.all([
        tx.category.findMany({
          where: {
            userId,
            id: { in: named(befores.map((b) => b.categoryId)) },
          },
          select: { id: true },
        }),
        tx.account.findMany({
          where: {
            userId,
            deletedAt: null,
            id: { in: named(befores.map((b) => b.transferAccountId)) },
          },
          select: { id: true },
        }),
      ]);
      const ownCategories = new Set(categories.map((category) => category.id));
      const liveAccounts = new Set(accounts.map((account) => account.id));
      const canGoBack = (row: { accountId: string }, before: RowTag) =>
        (before.categoryId === null || ownCategories.has(before.categoryId)) &&
        (before.transferAccountId === null ||
          (liveAccounts.has(before.transferAccountId) &&
            before.transferAccountId !== row.accountId));

      const written: typeof pairs = [];
      for (const pair of pairs) {
        const out = rows.get(pair.outId);
        const into = rows.get(pair.inId);
        if (!out || !into || !isMarkedAsTransfer(out, into)) continue;
        if (!canGoBack(out, pair.outBefore) || !canGoBack(into, pair.inBefore))
          continue;
        const count = await writePair(
          tx,
          userId,
          [out, into],
          beforeTags(pair),
        );
        if (count === 2) written.push(pair);
      }
      return {
        restored: written.length,
        skipped: pairs
          .filter((pair) => !written.includes(pair))
          .map(({ outId, inId }) => ({ outId, inId })),
      };
    },
  });
}

const restoreRowsSchema = z.object({
  rows: z
    .array(
      z.object({
        id: z.string().uuid(),
        before: rowTagSchema,
        after: rowTagSchema,
      }),
    )
    .min(1)
    .max(500),
});

// The Undo after a category change in the ledger: puts each row back to what
// it held before, in one transaction.
//
// Like unmarkPairsAsTransfer, what the rows held comes back from the browser
// and is checked like any other input. A row is put back, and its id returned
// in `restored`, only if it is the user's, live, and still holds exactly what
// the change set (a row changed since keeps its newer change), and it goes
// back to nothing, to a category of the user's (deleted since is fine: the row
// held it), or to a transfer to another live account of the user's. Every
// other row comes back in `skipped`, counted from the writes.
export async function restoreRows(
  input: z.input<typeof restoreRowsSchema>,
): Promise<{ restored: string[]; skipped: string[] }> {
  return transactionsAction(input, {
    schema: restoreRowsSchema,
    affects: ["ledger", "budgetActuals"],
    atomic: true,
    run: async ({ userId, input: { rows }, tx }) => {
      const ids = rows.map((row) => row.id);
      const named = (values: (string | null)[]) =>
        values.filter((id): id is string => id !== null);

      // Locked in id order, so a save from another tab waits rather than
      // landing between the check and the write.
      await tx.$queryRaw`
      SELECT id FROM "Transaction"
      WHERE id = ANY(${ids}::uuid[]) AND "userId" = ${userId}::uuid
      ORDER BY id
      FOR UPDATE`;
      const [owned, categories, accounts] = await Promise.all([
        tx.transaction.findMany({
          where: { id: { in: ids }, userId, deletedAt: null },
          select: { id: true, accountId: true },
        }),
        tx.category.findMany({
          where: {
            userId,
            id: { in: named(rows.map((row) => row.before.categoryId)) },
          },
          select: { id: true },
        }),
        tx.account.findMany({
          where: {
            userId,
            deletedAt: null,
            id: { in: named(rows.map((row) => row.before.transferAccountId)) },
          },
          select: { id: true },
        }),
      ]);
      const accountOf = new Map(owned.map((row) => [row.id, row.accountId]));
      const ownCategories = new Set(categories.map((category) => category.id));
      const liveAccounts = new Set(accounts.map((account) => account.id));

      const written: string[] = [];
      for (const { id, before, after } of rows) {
        const accountId = accountOf.get(id);
        if (accountId === undefined) continue;
        if (before.categoryId !== null && !ownCategories.has(before.categoryId))
          continue;
        if (
          before.transferAccountId !== null &&
          (!liveAccounts.has(before.transferAccountId) ||
            before.transferAccountId === accountId)
        )
          continue;
        const { count } = await tx.transaction.updateMany({
          where: {
            id,
            userId,
            deletedAt: null,
            categoryId: after.categoryId,
            transferAccountId: after.transferAccountId,
            isCategoryConfirmed: after.isCategoryConfirmed,
            isCategorySuggestedByAi: after.isCategorySuggestedByAi,
          },
          data: toTag(fromTag(before)),
        });
        if (count === 1) written.push(id);
      }
      const back = new Set(written);
      return { restored: written, skipped: ids.filter((id) => !back.has(id)) };
    },
  });
}

export type DismissOutcome =
  | { ok: true; dismissed: number; skipped: { outId: string; inId: string }[] }
  | { ok: false; reason: string };

// "Not a transfer": hides each pair by storing both row ids with a snapshot of
// each row's amount, date and account. The pair stays hidden only while both
// rows still match it. Only a real possible pair of the user's own rows is
// stored, so the action cannot be used to write arbitrary records; the rest
// come back in `skipped`. Over the cap nothing is stored and the reason comes
// back to show. The ledger is refreshed on every path, so rows it hid
// optimistically return when nothing was stored behind them.
export async function dismissPairs(input: PairsInput): Promise<DismissOutcome> {
  return transactionsAction(input, {
    schema: pairsSchema,
    affects: ["ledger"],
    run: async ({ userId, input: { pairs } }) => {
      const rows = await pairRows(prisma, userId, pairs);

      const matched = pairs.flatMap((pair) => {
        const out = rows.get(pair.outId);
        const into = rows.get(pair.inId);
        return out && into && isMatch(out, into)
          ? [{ pair, snapshot: snapshotOf(out, into) }]
          : [];
      });
      const skipped = pairs.filter(
        (pair) => !matched.some((m) => m.pair === pair),
      );

      try {
        if (matched.length > 0) {
          await prisma.$transaction((tx) =>
            dismissWithinCap(
              tx,
              userId,
              matched.map((m) => m.snapshot),
            ),
          );
        }
      } catch (err) {
        if (!(err instanceof DismissLimitError)) throw err;
        return { ok: false, reason: err.message };
      }

      return { ok: true, dismissed: matched.length, skipped };
    },
  });
}

// Unhide, and the Undo after "Not a transfer": removes the pairs' records, so
// they are offered again.
export async function unhidePairs(
  input: PairsInput,
): Promise<{ unhidden: number }> {
  return transactionsAction(input, {
    schema: pairsSchema,
    affects: ["ledger"],
    run: async ({ userId, input: { pairs } }) => {
      const result = await prisma.dismissedTransferPair.deleteMany({
        where: {
          userId,
          OR: pairs.map(({ outId, inId }) => {
            const [firstId, secondId] = orderedIds(outId, inId);
            return { firstId, secondId };
          }),
        },
      });

      return { unhidden: result.count };
    },
  });
}
