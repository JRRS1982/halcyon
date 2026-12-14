import "server-only";
import type { AiSuggestRun } from "@prisma/client";
import { askClaude } from "@/lib/ai/client";
import { alertOwnerAiUnavailable } from "@/lib/ai/ownerAlert";
import { prisma } from "@/lib/prisma";
import { checkRateLimit } from "@/lib/rateLimit";
import {
  asStopReason,
  type RunSummary,
  type StartResult,
  type StopReason,
} from "./aiNotice";
import {
  answerSchema,
  batchMerchants,
  buildPrompt,
  type CategoryPick,
  groupMerchants,
  type MerchantGroup,
  readAnswer,
} from "./aiSuggest";
import {
  getOrProvisionCategories,
  type LedgerCategory,
  loadCategoryHistory,
} from "./categories";
import {
  EMPTY_WHERE,
  noFit as foundNoFit,
  pencil,
  toColumns,
} from "./categorisation";
import { possibleTransferIds } from "./currentPairs";
import { buildCategoryMemory, descriptionKey } from "./memory";

// One AI suggestion run (ADR-005): what an import or Suggest categories
// starts. Starting is quick and answers at once: memory first, the limits,
// then a run record listing the rows the AI will fill. The calls to Anthropic
// happen afterwards, in the background, batch by batch, newest merchants
// first; the ledger reads the run record to show which rows are still waiting.

// How many uncategorised rows one run reads. Generous for a first import's
// backlog, and bounds the read for a user with years of untouched rows.
const CANDIDATE_WINDOW = 5000;

// Room for a full batch's compact answer (a few tokens a merchant).
const MAX_ANSWER_TOKENS = 4096;

// Batches in flight at once. The first is small and returns first.
const CONCURRENT_BATCHES = 3;

// A run still RUNNING after this is dead: its function was killed. Above the
// page's 90-second maxDuration, so a live run is never mistaken for one.
export const RUN_EXPIRY_MS = 3 * 60 * 1000;

// Only a row still holding nothing is written: a row the user filed while the
// call was in flight keeps the user's choice.
const STILL_EMPTY = { deletedAt: null, ...EMPTY_WHERE } as const;

const isLive = (run: Pick<AiSuggestRun, "status" | "startedAt">, now: Date) =>
  run.status === "RUNNING" &&
  now.getTime() - run.startedAt.getTime() < RUN_EXPIRY_MS;

const pencilRows = (
  userId: string,
  writes: CategoryPick[],
  by: "memory" | "ai",
) =>
  prisma.$transaction(
    writes.map(({ transactionIds, categoryId }) =>
      prisma.transaction.updateMany({
        where: { id: { in: transactionIds }, userId, ...STILL_EMPTY },
        data: toColumns(pencil(categoryId, by)),
      }),
    ),
  );

const countOf = (results: { count: number }[]) =>
  results.reduce((sum, { count }) => sum + count, 0);

// Merchants the AI has already found no fit for. An automatic run leaves them
// out; Suggest categories asks again.
const noFitMerchants = async (userId: string): Promise<Set<string>> => {
  const rows = await prisma.transaction.findMany({
    where: { userId, deletedAt: null, aiNoFitAt: { not: null } },
    distinct: ["description"],
    select: { description: true },
    take: CANDIDATE_WINDOW,
  });
  return new Set(rows.map((row) => descriptionKey(row.description)));
};

/**
 * Starts a run for the user's uncategorised rows (in `batchId` when given):
 * fills what memory knows, checks the limits, and records which rows the AI
 * will be asked about. Returns the plan; `execute` carries it out and is meant
 * to be handed to `after()`. `isAutomatic` (after an import) leaves out
 * merchants the AI has already found no fit for.
 */
export async function startRun(
  userId: string,
  input: { batchId?: string; isAutomatic: boolean },
): Promise<{ result: StartResult; execute?: () => Promise<void> }> {
  const now = new Date();
  const latest = await prisma.aiSuggestRun.findFirst({
    where: { userId },
    orderBy: { startedAt: "desc" },
    select: { id: true, status: true, startedAt: true },
  });
  if (latest && isLive(latest, now)) {
    return { result: { status: "running", runId: latest.id } };
  }

  const [candidates, transferIds, history, skipped] = await Promise.all([
    prisma.transaction.findMany({
      where: {
        userId,
        ...STILL_EMPTY,
        ...(input.batchId ? { importBatchId: input.batchId } : {}),
      },
      orderBy: { date: "desc" },
      take: CANDIDATE_WINDOW,
      select: {
        id: true,
        date: true,
        description: true,
        amount: true,
        extra: true,
      },
    }),
    possibleTransferIds(userId),
    loadCategoryHistory(userId),
    input.isAutomatic ? noFitMerchants(userId) : new Set<string>(),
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
    await pencilRows(
      userId,
      [...byMemory].map(([categoryId, transactionIds]) => ({
        categoryId,
        transactionIds,
      })),
      "memory",
    ),
  );

  const groups = groupMerchants(unknown).filter(
    (group) => !skipped.has(group.merchant),
  );
  if (groups.length === 0) return { result: { status: "nothing", fromMemory } };

  // Charged per merchant, the user's bucket first, then the app-wide spend
  // cap. Both fail closed, and a store outage is a failure, not a limit.
  for (const [action, subject, reason] of [
    ["ai-suggest", userId, "limited"],
    ["ai-suggest-global", "all", "paused"],
  ] as const) {
    const verdict = await checkRateLimit(action, subject, groups.length);
    if (verdict === "limited")
      return { result: { status: "stopped", reason, fromMemory } };
    if (verdict === "unavailable")
      return { result: { status: "stopped", reason: "failed", fromMemory } };
  }

  const run = await prisma.aiSuggestRun.create({
    data: {
      userId,
      importBatchId: input.batchId ?? null,
      transactionIds: groups.flatMap((group) => group.transactionIds),
      merchants: groups.length,
      fromMemory,
    },
    select: { id: true },
  });
  return {
    result: { status: "started", runId: run.id, fromMemory },
    execute: () => executeRun(userId, run.id, groups),
  };
}

type BatchOutcome = "done" | "failed" | "unavailable";

const askBatch = async (
  userId: string,
  runId: string,
  batch: MerchantGroup[],
  categories: LedgerCategory[],
): Promise<BatchOutcome> => {
  const prompt = buildPrompt(batch, categories);
  const answer = await askClaude({
    system: prompt.system,
    user: prompt.user,
    schema: answerSchema,
    maxTokens: MAX_ANSWER_TOKENS,
  });
  if (!answer.ok && answer.reason !== "refused") return answer.reason;

  // A refusal is the AI declining these merchants: the same as no fit.
  const { picks, noFit } = answer.ok
    ? readAnswer(answer.value, batch, prompt.refs, categories)
    : { picks: [], noFit: batch };
  const suggested = countOf(await pencilRows(userId, picks, "ai"));
  await prisma.transaction.updateMany({
    where: {
      id: { in: noFit.flatMap((group) => group.transactionIds) },
      userId,
      ...STILL_EMPTY,
    },
    data: toColumns(foundNoFit(new Date())),
  });
  await prisma.aiSuggestRun.update({
    where: { id: runId },
    data: {
      suggested: { increment: suggested },
      noFit: { increment: noFit.length },
    },
  });
  return "done";
};

/**
 * Asks the AI about `groups` in batches, at most CONCURRENT_BATCHES at a time,
 * writing each batch's answer as it lands. A failed batch leaves its rows
 * empty and the others carry on; an account problem (no credit, bad key)
 * stops the rest and tells the owner. Never throws: the run is closed either
 * way.
 */
async function executeRun(
  userId: string,
  runId: string,
  groups: MerchantGroup[],
): Promise<void> {
  const outcomes: BatchOutcome[] = [];
  try {
    const categories = await getOrProvisionCategories(userId);
    const queue = batchMerchants(groups);
    const worker = async () => {
      for (
        let batch = queue.shift();
        batch && !outcomes.includes("unavailable");
        batch = queue.shift()
      ) {
        outcomes.push(await askBatch(userId, runId, batch, categories));
      }
    };
    await Promise.all(Array.from({ length: CONCURRENT_BATCHES }, worker));
  } catch {
    outcomes.push("failed");
  }

  const stopReason: StopReason | null = outcomes.includes("unavailable")
    ? "unavailable"
    : outcomes.includes("failed")
      ? "failed"
      : null;
  if (stopReason === "unavailable") await alertOwnerAiUnavailable();
  await prisma.aiSuggestRun.update({
    where: { id: runId },
    data: {
      status: outcomes.includes("done") ? "DONE" : "FAILED",
      stopReason,
      finishedAt: new Date(),
    },
  });
}

/** Where a run has got to, for the ledger's progress and closing notice. */
export async function readRun(
  userId: string,
  runId: string,
): Promise<RunSummary | null> {
  const run = await prisma.aiSuggestRun.findFirst({
    where: { id: runId, userId },
  });
  if (!run) return null;
  const isFinished = !isLive(run, new Date());
  // A run that expired without closing was killed part way.
  const stopReason =
    run.status === "RUNNING" && isFinished
      ? "failed"
      : asStopReason(run.stopReason);
  return {
    isFinished,
    suggested: run.suggested,
    fromMemory: run.fromMemory,
    noFit: run.noFit,
    stopReason,
  };
}

/**
 * The user's live run, if any, and which of `transactionIds` (the rows on
 * screen) it is still to fill: listed in the run, still empty, and not yet
 * answered with no fit during this run.
 */
export async function waitingRows(
  userId: string,
  transactionIds: string[],
): Promise<{ runId: string | null; waitingIds: string[] }> {
  const run = await prisma.aiSuggestRun.findFirst({
    where: { userId },
    orderBy: { startedAt: "desc" },
    select: { id: true, status: true, startedAt: true, transactionIds: true },
  });
  if (!run || !isLive(run, new Date())) return { runId: null, waitingIds: [] };

  const listed = new Set(run.transactionIds);
  const rows = await prisma.transaction.findMany({
    where: {
      id: { in: transactionIds.filter((id) => listed.has(id)) },
      userId,
      ...STILL_EMPTY,
      OR: [{ aiNoFitAt: null }, { aiNoFitAt: { lt: run.startedAt } }],
    },
    select: { id: true },
  });
  return { runId: run.id, waitingIds: rows.map((row) => row.id) };
}
