import type { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import type { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireTransactionsEnabled } from "@/lib/settings/server";

// The envelope every transactions server action shares: the feature gate, the
// input parse, the ownership check on rows the input points at, the database
// transaction when the action asks for one, and the revalidation of the pages
// its write changes. A plain module, not "use server": a "use server" file
// turns every export into an action, and an action cannot take a transaction
// client.

/**
 * The pages each kind of transactions write changes, so which writes move the
 * budget is stated here once rather than implied by each action's paths.
 */
export const EFFECTS = {
  // The ledger itself: every write the transactions page makes.
  ledger: ["/transactions"],
  // Category and transfer actuals: the budget sheet's Actual column and the
  // dashboard's charts and insights both total the ledger's rows.
  budgetActuals: ["/budget", "/dashboard"],
  // The account list on the Settings page.
  accountList: ["/settings"],
  // An account's value for a month: the balance sheet, and the dashboard's
  // net worth figures and balance charts, which read the same rows.
  balanceValues: ["/balance", "/dashboard"],
} as const satisfies Record<string, readonly string[]>;

export type Effect = keyof typeof EFFECTS;

/** The paths to revalidate for `affects`, each once. */
export const pathsFor = (affects: readonly Effect[]): string[] => [
  ...new Set(affects.flatMap((effect) => EFFECTS[effect])),
];

/** Rows the input names that must be the user's and live; null names none. */
type Owns = { account?: string | null; category?: string | null };

type Context<T> = { userId: string; input: T };

type Plain<T, R> = {
  atomic?: false;
  run: (context: Context<T>) => Promise<R>;
};

type Atomic<T, R> = {
  atomic: true;
  run: (context: Context<T> & { tx: Prisma.TransactionClient }) => Promise<R>;
};

type Spec<S extends z.ZodType, R> = {
  schema: S;
  affects: readonly Effect[];
  owns?: (input: z.output<S>) => Owns;
} & (Plain<z.output<S>, R> | Atomic<z.output<S>, R>);

// Both reads at once, but the account is reported first, as the actions
// always have.
async function checkOwns(userId: string, { account, category }: Owns) {
  const live = { userId, deletedAt: null };
  const [ownAccount, ownCategory] = await Promise.all([
    account
      ? prisma.account.findFirst({
          where: { id: account, ...live },
          select: { id: true },
        })
      : true,
    category
      ? prisma.category.findFirst({
          where: { id: category, ...live },
          select: { id: true },
        })
      : true,
  ]);
  if (!ownAccount) throw new Error("Account not found");
  if (!ownCategory) throw new Error("Category not found");
}

/**
 * Runs one transactions server action: redirects when the feature is off,
 * parses `input` with `schema`, checks the rows `owns` names, calls `run`
 * (inside one database transaction when `atomic`), and only once it has
 * returned revalidates the pages `affects` names. A throw revalidates nothing.
 */
export async function transactionsAction<S extends z.ZodType, R>(
  input: unknown,
  spec: Spec<S, R>,
): Promise<R> {
  const userId = await requireTransactionsEnabled();
  const parsed = spec.schema.parse(input);
  if (spec.owns) await checkOwns(userId, spec.owns(parsed));

  const result = spec.atomic
    ? await prisma.$transaction((tx) => spec.run({ userId, input: parsed, tx }))
    : await spec.run({ userId, input: parsed });

  for (const path of pathsFor(spec.affects)) revalidatePath(path);
  return result;
}
