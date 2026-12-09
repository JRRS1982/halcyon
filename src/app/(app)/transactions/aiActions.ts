"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { askClaude, isAiConfigured } from "@/lib/ai/client";
import { prisma } from "@/lib/prisma";
import { checkRateLimit } from "@/lib/rateLimit";
import {
  getCurrentUserSettings,
  requireTransactionsEnabled,
} from "@/lib/settings/server";
import {
  type AiRoundResult,
  answerSchema,
  buildPrompt,
  groupMerchants,
  MAX_AI_MERCHANTS_PER_CALL,
  merchantKey,
  readAnswer,
} from "@/lib/transactions/aiSuggest";
import { buildCategoryMemory, descriptionKey } from "@/lib/transactions/memory";
import {
  getOrProvisionCategories,
  loadCategoryHistory,
  possibleTransferIds,
} from "@/lib/transactions/server";

// AI category suggestions (ADR-005). One action for both triggers: after an
// import (with its batch) and the ledger's backlog button (without one). The
// import itself never waits on it, so an AI outage only ever costs suggestions.

// How many uncategorised rows one call reads. Generous for a first import's
// backlog, and bounds the read for a user with years of untouched rows.
const CANDIDATE_WINDOW = 5000;

// Room for 100 short answers plus the model's own thinking at low effort.
const MAX_ANSWER_TOKENS = 4096;

// `skip` names merchants an earlier round of the same press already asked
// about (merchantKey); bounded by the rounds one press can make.
const inputSchema = z.object({
  batchId: z.string().uuid().optional(),
  skip: z.array(z.string().max(200)).max(1000).optional(),
});

// Only a row still holding nothing is written: a row the user filed while the
// call was in flight keeps the user's choice.
const STILL_EMPTY = {
  deletedAt: null,
  categoryId: null,
  transferAccountId: null,
} as const;

const pencil = (
  userId: string,
  writes: { transactionIds: string[]; categoryId: string }[],
  isCategorySuggestedByAi: boolean,
) =>
  prisma.$transaction(
    writes.map(({ transactionIds, categoryId }) =>
      prisma.transaction.updateMany({
        where: { id: { in: transactionIds }, userId, ...STILL_EMPTY },
        data: {
          categoryId,
          isCategoryConfirmed: false,
          isCategorySuggestedByAi,
        },
      }),
    ),
  );

const countOf = (results: { count: number }[]) =>
  results.reduce((sum, { count }) => sum + count, 0);

/**
 * Suggests categories for the user's uncategorised rows (in `batchId` when
 * given): memory first, then Anthropic for at most 100 merchants it cannot
 * place, leaving out those in `skip`. Refuses before any call when the switch
 * is off or no key is set.
 */
export async function suggestCategoriesWithAi(
  input: z.input<typeof inputSchema>,
): Promise<AiRoundResult> {
  const userId = await requireTransactionsEnabled();
  const { batchId, skip } = inputSchema.parse(input);
  const skipped = new Set(skip);
  const { aiCategorySuggestionsEnabled } = await getCurrentUserSettings();
  if (!aiCategorySuggestionsEnabled || !isAiConfigured())
    return { status: "off" };

  const [candidates, transferIds, history] = await Promise.all([
    prisma.transaction.findMany({
      where: {
        userId,
        ...STILL_EMPTY,
        ...(batchId ? { importBatchId: batchId } : {}),
      },
      orderBy: { date: "desc" },
      take: CANDIDATE_WINDOW,
      select: { id: true, description: true, amount: true, extra: true },
    }),
    possibleTransferIds(userId),
    loadCategoryHistory(userId),
  ]);
  const rows = candidates
    .filter((row) => !transferIds.has(row.id))
    .map((row) => ({ ...row, amount: Number(row.amount) }));

  // Memory may know a merchant now that it did not at import time: the user
  // approved a sibling row since. Its answer wins and the AI is not asked.
  const memory = buildCategoryMemory(history);
  const byMemory = new Map<string, string[]>();
  const unknown = rows.filter((row) => {
    const categoryId = memory.get(descriptionKey(row.description));
    if (!categoryId) return true;
    byMemory.set(categoryId, [...(byMemory.get(categoryId) ?? []), row.id]);
    return false;
  });
  const fromMemory = countOf(
    await pencil(
      userId,
      [...byMemory].map(([categoryId, transactionIds]) => ({
        categoryId,
        transactionIds,
      })),
      false,
    ),
  );

  const groups = groupMerchants(unknown).filter(
    (group) => !skipped.has(merchantKey(group)),
  );
  const sent = groups.slice(0, MAX_AI_MERCHANTS_PER_CALL);
  const remaining = groups.length - sent.length;
  const asked = sent.map(merchantKey);
  // Every way out redraws what this call wrote, memory's rows included: they
  // are written before the limit is checked, so they stand whatever follows.
  const redraw = (suggested: number) => {
    if (suggested + fromMemory === 0) return;
    revalidatePath("/transactions");
    revalidatePath("/budget");
    revalidatePath("/dashboard");
  };
  const done = (suggested: number, noFit: number): AiRoundResult => {
    redraw(suggested);
    return { status: "done", suggested, fromMemory, noFit, remaining, asked };
  };
  const stopped = (status: "limited" | "failed"): AiRoundResult => {
    redraw(0);
    return { status, suggested: 0, fromMemory };
  };
  if (sent.length === 0) return done(0, 0);

  // Per user, then app-wide: the second is the spend cap. Both fail closed,
  // and a store outage is reported as a failure, not as a limit reached.
  for (const [action, subject] of [
    ["ai-suggest", userId],
    ["ai-suggest-global", "all"],
  ] as const) {
    const verdict = await checkRateLimit(action, subject);
    if (verdict === "limited") return stopped("limited");
    if (verdict === "unavailable") return stopped("failed");
  }

  const categories = await getOrProvisionCategories(userId);
  const prompt = buildPrompt(sent, categories);
  const answer = await askClaude({
    system: prompt.system,
    user: prompt.user,
    schema: answerSchema,
    maxTokens: MAX_ANSWER_TOKENS,
  });
  if (!answer.ok) {
    return answer.reason === "refused"
      ? done(0, sent.length)
      : stopped("failed");
  }

  const picks = readAnswer(answer.value, sent, prompt.refs, categories);
  const suggested = countOf(await pencil(userId, picks, true));
  return done(suggested, sent.length - picks.length);
}
