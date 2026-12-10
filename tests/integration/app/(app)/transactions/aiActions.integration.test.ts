// startAiSuggestions and the run it hands to after(): the one path from a
// user's ledger to Anthropic (ADR-005). If it is wrong, a user who never opted
// in has data sent, a payment to a friend is sent by name, the AI overwrites a
// category the user chose, a limit is charged per click instead of per
// merchant, or a failure reads as "no suggestions". Anthropic, email and the
// request lifecycle are the boundaries replaced here.

import {
  chargesTo,
  exhaust,
  removeStore,
} from "@test/support/fakeRateLimitStore";
import { TEST_USER_ID } from "@test/support/helpers";
import { after } from "next/server";
import {
  readAiSuggestions,
  startAiSuggestions,
} from "@/app/(app)/transactions/aiActions";
import { buildAccountData } from "@/lib/accounts/creation";
import { askClaude, isAiConfigured } from "@/lib/ai/client";
import { prisma } from "@/lib/prisma";
import { RUN_EXPIRY_MS, waitingRows } from "@/lib/transactions/aiRun";

jest.mock("@/lib/ai/client", () => ({
  askClaude: jest.fn(),
  isAiConfigured: jest.fn(),
}));
jest.mock("next/server", () => ({
  ...jest.requireActual("next/server"),
  after: jest.fn(),
}));
const sendEmail = jest.fn();
jest.mock("@/lib/email/send", () => ({
  isEmailConfigured: () => true,
  sendEmail: (...args: unknown[]) => sendEmail(...args),
}));
jest.mock("@/lib/env", () => ({
  ...jest.requireActual("@/lib/env"),
  emailEnv: { OWNER_ALERT_EMAIL: "owner@example.test" },
}));

const ask = askClaude as jest.MockedFunction<typeof askClaude>;
const configured = isAiConfigured as jest.MockedFunction<typeof isAiConfigured>;
const scheduled = after as jest.MockedFunction<typeof after>;

const OTHER_USER = "00000000-0000-0000-0000-0000000000bb";

type Sent = {
  categories: { ref: string; name: string }[];
  merchants: { id: number; merchant: string; direction: string }[];
};
const sentMerchants = (call = 0): string[] =>
  (JSON.parse(ask.mock.calls[call]?.[0].user ?? "{}") as Sent).merchants.map(
    (m) => m.merchant,
  );

// Answers every merchant named in `fits` with that category, by name.
const answerWith = (fits: Record<string, string>) =>
  ask.mockImplementation(async ({ user }) => {
    const { categories, merchants }: Sent = JSON.parse(user);
    const picks = categories.map((c) => ({
      ref: c.ref,
      merchants: merchants
        .filter((m) => fits[m.merchant] === c.name)
        .map((m) => m.id),
    }));
    return { ok: true, value: { picks } } as never;
  });

/** Runs what the action handed to after(), as Next does once it answers. */
const finishInBackground = async () => {
  for (const [task] of scheduled.mock.calls) {
    if (typeof task === "function") await task();
  }
  scheduled.mockClear();
};

const switchOn = () =>
  prisma.userSettings.update({
    where: { userId: TEST_USER_ID },
    data: { aiCategorySuggestionsEnabled: true },
  });

const account = (name: string, userId = TEST_USER_ID) =>
  prisma.account.create({
    data: { userId, name, ...buildAccountData({ type: "CURRENT_ACCOUNT" }) },
  });

const category = (label: string, type: "INCOME" | "EXPENSE" = "EXPENSE") =>
  prisma.category.create({
    data: {
      userId: TEST_USER_ID,
      type,
      section: type === "EXPENSE" ? "VARIABLE" : "OTHER",
      label,
    },
  });

let day = 0;
const row = (
  accountId: string,
  description: string,
  data: {
    amount?: number;
    userId?: string;
    categoryId?: string;
    date?: string;
    importBatchId?: string;
  } = {},
) => {
  day += 1;
  return prisma.transaction.create({
    data: {
      userId: data.userId ?? TEST_USER_ID,
      accountId,
      importBatchId: data.importBatchId ?? null,
      date: new Date(data.date ?? `2026-0${1 + (day % 9)}-1${day % 9}`),
      amount: data.amount ?? -4.2,
      description,
      categoryId: data.categoryId ?? null,
    },
  });
};

const stored = (id: string) =>
  prisma.transaction.findUniqueOrThrow({
    where: { id },
    select: {
      categoryId: true,
      isCategoryConfirmed: true,
      isCategorySuggestedByAi: true,
    },
  });

const startedRunId = (
  result: Awaited<ReturnType<typeof startAiSuggestions>>,
) => (result.status === "started" ? result.runId : "");

beforeEach(() => {
  ask.mockReset();
  configured.mockReset().mockReturnValue(true);
  scheduled.mockReset();
  sendEmail.mockReset().mockResolvedValue({ ok: true, id: "msg_1" });
});

describe("startAiSuggestions (integration)", () => {
  test("refuses when the switch is off, and sends nothing", async () => {
    const current = await account("Current");
    await row(current.id, "GREGGS 1234");

    await expect(startAiSuggestions({})).resolves.toEqual({ status: "off" });
    expect(scheduled).not.toHaveBeenCalled();
    expect(await prisma.aiSuggestRun.count()).toBe(0);
  });

  test("refuses when the server has no Anthropic key, and sends nothing", async () => {
    await switchOn();
    configured.mockReturnValue(false);
    const current = await account("Current");
    await row(current.id, "GREGGS 1234");

    await expect(startAiSuggestions({})).resolves.toEqual({ status: "off" });
    expect(scheduled).not.toHaveBeenCalled();
  });

  // The import must not wait on Anthropic: the call happens after the answer.
  test("answers before asking the AI, then pencils its category onto every row of the merchant", async () => {
    await switchOn();
    const current = await account("Current");
    const eating = await category("Eating out");
    const one = await row(current.id, "GREGGS 1234");
    const two = await row(current.id, "GREGGS 5678");
    const unknown = await row(current.id, "UNKNOWN LTD");
    answerWith({ greggs: "Eating out" });

    const result = await startAiSuggestions({});

    expect(result).toMatchObject({ status: "started", fromMemory: 0 });
    expect(ask).not.toHaveBeenCalled();

    await finishInBackground();

    for (const id of [one.id, two.id]) {
      expect(await stored(id)).toEqual({
        categoryId: eating.id,
        isCategoryConfirmed: false,
        isCategorySuggestedByAi: true,
      });
    }
    expect((await stored(unknown.id)).categoryId).toBeNull();
    await expect(readAiSuggestions(startedRunId(result))).resolves.toEqual({
      isFinished: true,
      suggested: 2,
      fromMemory: 0,
      noFit: 1,
      stopReason: null,
    });
  });

  test("sends merchant names without digits, and nothing about amounts, dates or accounts", async () => {
    await switchOn();
    const current = await account("Joint account");
    await category("Eating out");
    await row(current.id, "GREGGS 1234 LONDON", { amount: -98.76 });
    answerWith({});

    await startAiSuggestions({});
    await finishInBackground();

    const { user, system } = ask.mock.calls[0]?.[0] ?? { user: "", system: "" };
    expect(sentMerchants()).toEqual(["greggs london"]);
    for (const leak of ["98.76", "Joint account", "2026", TEST_USER_ID]) {
      expect(user + system).not.toContain(leak);
    }
  });

  // The owner's rule: a payment to or from a person stays memory-only.
  test("never sends a payment to or from a person", async () => {
    await switchOn();
    const current = await account("Current");
    await category("Eating out");
    const friend = await row(current.id, "FASTER PAYMENT TO J SMITH");
    await row(current.id, "MR A PATEL");
    await row(current.id, "GREGGS 1");
    answerWith({});

    await startAiSuggestions({});
    await finishInBackground();

    expect(sentMerchants()).toEqual(["greggs"]);
    expect(JSON.stringify(ask.mock.calls)).not.toMatch(/smith|patel/i);
    expect((await stored(friend.id)).categoryId).toBeNull();
  });

  test("lets memory answer first, unmarked, and does not ask about it", async () => {
    await switchOn();
    const current = await account("Current");
    const groceries = await category("Groceries");
    await row(current.id, "ALDI 1", { categoryId: groceries.id });
    const fresh = await row(current.id, "ALDI 2");

    await expect(startAiSuggestions({})).resolves.toEqual({
      status: "nothing",
      fromMemory: 1,
    });
    expect(scheduled).not.toHaveBeenCalled();
    expect(await stored(fresh.id)).toEqual({
      categoryId: groceries.id,
      isCategoryConfirmed: false,
      isCategorySuggestedByAi: false,
    });
  });

  test("keeps a category the user chose while the AI call was in flight", async () => {
    await switchOn();
    const current = await account("Current");
    await category("Eating out");
    const mine = await category("Treats");
    const tx = await row(current.id, "GREGGS 1");
    answerWith({ greggs: "Eating out" });

    const result = await startAiSuggestions({});
    await prisma.transaction.update({
      where: { id: tx.id },
      data: { categoryId: mine.id },
    });
    await finishInBackground();

    expect(await stored(tx.id)).toEqual({
      categoryId: mine.id,
      isCategoryConfirmed: true,
      isCategorySuggestedByAi: false,
    });
    await expect(
      readAiSuggestions(startedRunId(result)),
    ).resolves.toMatchObject({ suggested: 0 });
  });

  test("never reads or touches another user's rows or runs", async () => {
    await switchOn();
    await prisma.user.create({ data: { id: OTHER_USER } });
    const theirs = await account("Theirs", OTHER_USER);
    const other = await row(theirs.id, "GREGGS 9", { userId: OTHER_USER });
    const theirRun = await prisma.aiSuggestRun.create({
      data: { userId: OTHER_USER, transactionIds: [other.id] },
    });

    await expect(startAiSuggestions({})).resolves.toEqual({
      status: "nothing",
      fromMemory: 0,
    });
    await expect(readAiSuggestions(theirRun.id)).resolves.toBeNull();
    expect((await stored(other.id)).categoryId).toBeNull();
  });

  test("leaves out both sides of a possible transfer", async () => {
    await switchOn();
    const current = await account("Current");
    const savings = await account("Savings");
    await category("Eating out");
    await row(current.id, "MOVE MONEY OUT", {
      amount: -250,
      date: "2026-11-02",
    });
    await row(savings.id, "MOVE MONEY IN", { amount: 250, date: "2026-11-02" });
    await row(current.id, "GREGGS 1");
    answerWith({});

    await startAiSuggestions({});
    await finishInBackground();

    expect(sentMerchants()).toEqual(["greggs"]);
  });

  test("only asks about the import it is given", async () => {
    await switchOn();
    const current = await account("Current");
    await category("Eating out");
    const batch = await prisma.importBatch.create({
      data: { userId: TEST_USER_ID, accountId: current.id },
    });
    await row(current.id, "PRET 1", { importBatchId: batch.id });
    await row(current.id, "GREGGS 1");
    answerWith({});

    await startAiSuggestions({ batchId: batch.id });
    await finishInBackground();

    expect(sentMerchants()).toEqual(["pret"]);
  });

  // The rows on screen are the newest, so they must be the first to fill.
  test("asks about the newest merchants first, in a small first batch", async () => {
    await switchOn();
    const current = await account("Current");
    await category("Eating out");
    await prisma.transaction.createMany({
      data: Array.from({ length: 30 }, (_, i) => ({
        userId: TEST_USER_ID,
        accountId: current.id,
        date: new Date(Date.UTC(2026, 0, 1 + i)),
        amount: -1,
        description: `SHOP ${String.fromCharCode(97 + (i % 26))}${String.fromCharCode(97 + Math.floor(i / 26))}`,
      })),
    });
    answerWith({});

    await startAiSuggestions({});
    await finishInBackground();

    const batches = ask.mock.calls.map((_, i) => sentMerchants(i));
    expect(batches.map((b) => b.length).sort()).toEqual([10, 20]);
    expect(batches.find((b) => b.length === 20)?.[0]).toBe("shop db");
  });

  test("starts no second run while one is going", async () => {
    await switchOn();
    const current = await account("Current");
    await row(current.id, "GREGGS 1");
    answerWith({});

    const first = await startAiSuggestions({});
    const second = await startAiSuggestions({});

    expect(second).toEqual({ status: "running", runId: startedRunId(first) });
    expect(scheduled).toHaveBeenCalledTimes(1);
  });

  test("shows which rows on screen are still waiting, until the AI answers", async () => {
    await switchOn();
    const current = await account("Current");
    await category("Eating out");
    const tx = await row(current.id, "GREGGS 1");
    answerWith({ greggs: "Eating out" });

    const result = await startAiSuggestions({});
    await expect(waitingRows(TEST_USER_ID, [tx.id])).resolves.toEqual({
      runId: startedRunId(result),
      waitingIds: [tx.id],
    });

    await finishInBackground();
    await expect(waitingRows(TEST_USER_ID, [tx.id])).resolves.toEqual({
      runId: null,
      waitingIds: [],
    });
  });

  // A run whose function was killed must not leave dots spinning for ever.
  test("reads a run that never closed as failed once it has expired", async () => {
    await switchOn();
    const run = await prisma.aiSuggestRun.create({
      data: {
        userId: TEST_USER_ID,
        startedAt: new Date(Date.now() - RUN_EXPIRY_MS - 1000),
      },
    });

    await expect(readAiSuggestions(run.id)).resolves.toMatchObject({
      isFinished: true,
      stopReason: "failed",
    });
  });

  test("is limited when the day's merchants are used, without calling Anthropic", async () => {
    await switchOn();
    const current = await account("Current");
    await row(current.id, "GREGGS 1");
    exhaust("ai-suggest");

    await expect(startAiSuggestions({})).resolves.toEqual({
      status: "stopped",
      reason: "limited",
      fromMemory: 0,
    });
    expect(scheduled).not.toHaveBeenCalled();
    expect(await prisma.aiSuggestRun.count()).toBe(0);
  });

  // Charged per merchant, so one large import cannot spend past the allowance.
  test("charges the allowance per merchant, not per press", async () => {
    await switchOn();
    const current = await account("Current");
    await row(current.id, "GREGGS 1");
    await row(current.id, "GREGGS 2");
    await row(current.id, "PRET 1");
    await row(current.id, "ALDI 1");

    await startAiSuggestions({});

    expect(chargesTo("ai-suggest", TEST_USER_ID)).toBe(3);
    expect(chargesTo("ai-suggest-global", "all")).toBe(3);
  });

  test("pauses when the app-wide cap is reached", async () => {
    await switchOn();
    const current = await account("Current");
    await row(current.id, "GREGGS 1");
    exhaust("ai-suggest-global");

    await expect(startAiSuggestions({})).resolves.toEqual({
      status: "stopped",
      reason: "paused",
      fromMemory: 0,
    });
    expect(scheduled).not.toHaveBeenCalled();
  });

  // A deploy with an Anthropic key but no Upstash has no limits to enforce, so
  // in production it must make no call at all rather than an uncapped one.
  test("makes no call in production when no rate-limit store is configured", async () => {
    const env = process.env as Record<string, string | undefined>;
    const original = env.NODE_ENV;
    env.NODE_ENV = "production";
    try {
      await switchOn();
      const current = await account("Current");
      await row(current.id, "GREGGS 1");
      removeStore();

      await expect(startAiSuggestions({})).resolves.toEqual({
        status: "stopped",
        reason: "failed",
        fromMemory: 0,
      });
      expect(scheduled).not.toHaveBeenCalled();
    } finally {
      env.NODE_ENV = original;
    }
  });

  test("reports a failed call as failed, changes no rows, and leaves the owner alone", async () => {
    await switchOn();
    const current = await account("Current");
    const tx = await row(current.id, "GREGGS 1");
    ask.mockResolvedValue({ ok: false, reason: "failed" });

    const result = await startAiSuggestions({});
    await finishInBackground();

    await expect(
      readAiSuggestions(startedRunId(result)),
    ).resolves.toMatchObject({
      isFinished: true,
      suggested: 0,
      stopReason: "failed",
    });
    expect((await stored(tx.id)).categoryId).toBeNull();
    expect(sendEmail).not.toHaveBeenCalled();
  });

  // No credit or a bad key is the owner's to fix: tell them, once a day.
  test("tells the owner when the account is the problem, at most once a day", async () => {
    await switchOn();
    const current = await account("Current");
    await row(current.id, "GREGGS 1");
    ask.mockResolvedValue({ ok: false, reason: "unavailable" });

    const first = await startAiSuggestions({});
    await finishInBackground();
    await startAiSuggestions({});
    await finishInBackground();

    await expect(readAiSuggestions(startedRunId(first))).resolves.toMatchObject(
      { stopReason: "unavailable" },
    );
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(sendEmail.mock.calls[0][0]).toMatchObject({
      to: "owner@example.test",
    });
    expect(JSON.stringify(sendEmail.mock.calls)).not.toMatch(/greggs/i);
  });

  test("counts a refusal as no fit for every merchant sent", async () => {
    await switchOn();
    const current = await account("Current");
    await row(current.id, "GREGGS 1");
    await row(current.id, "PRET 1");
    ask.mockResolvedValue({ ok: false, reason: "refused" });

    const result = await startAiSuggestions({});
    await finishInBackground();

    await expect(
      readAiSuggestions(startedRunId(result)),
    ).resolves.toMatchObject({ suggested: 0, noFit: 2, stopReason: null });
  });

  // No fit is remembered so the next import does not pay to ask again; the
  // user can still ask on purpose.
  test("after an import, skips merchants the AI found no fit for; Suggest categories asks again", async () => {
    await switchOn();
    const current = await account("Current");
    await row(current.id, "GREGGS 1");
    answerWith({});
    await startAiSuggestions({});
    await finishInBackground();

    const batch = await prisma.importBatch.create({
      data: { userId: TEST_USER_ID, accountId: current.id },
    });
    await row(current.id, "GREGGS 2", { importBatchId: batch.id });
    ask.mockClear();

    await expect(startAiSuggestions({ batchId: batch.id })).resolves.toEqual({
      status: "nothing",
      fromMemory: 0,
    });

    await startAiSuggestions({});
    await finishInBackground();
    expect(sentMerchants()).toEqual(["greggs"]);
  });
});
