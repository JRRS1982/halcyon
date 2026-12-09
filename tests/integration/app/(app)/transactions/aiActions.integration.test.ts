// suggestCategoriesWithAi: the one path from a user's ledger to Anthropic
// (ADR-005). If it is wrong, a user who never opted in has data sent, a
// payment to a friend is sent by name, the AI overwrites a category the user
// chose, or a failure reads as "no suggestions". Anthropic is the boundary,
// so the client wrapper is the one thing replaced here.

import { exhaust, removeStore } from "@test/support/fakeRateLimitStore";
import { TEST_USER_ID } from "@test/support/helpers";
import { revalidatePath } from "next/cache";
import { suggestCategoriesWithAi } from "@/app/(app)/transactions/aiActions";
import { buildAccountData } from "@/lib/accounts/creation";
import { askClaude, isAiConfigured } from "@/lib/ai/client";
import { prisma } from "@/lib/prisma";

jest.mock("@/lib/ai/client", () => ({
  askClaude: jest.fn(),
  isAiConfigured: jest.fn(),
}));

const ask = askClaude as jest.MockedFunction<typeof askClaude>;
const configured = isAiConfigured as jest.MockedFunction<typeof isAiConfigured>;

const OTHER_USER = "00000000-0000-0000-0000-0000000000bb";

type Sent = {
  categories: { ref: string; name: string }[];
  merchants: { id: string; merchant: string; direction: string }[];
};
const sent = (call = 0): Sent =>
  JSON.parse(ask.mock.calls[call]?.[0].user ?? "{}");

// Answers every merchant named in `fits` with that category, by name.
const answerWith = (fits: Record<string, string>) =>
  ask.mockImplementation(async ({ user }) => {
    const { categories, merchants }: Sent = JSON.parse(user);
    const refOf = (name: string) =>
      categories.find((c) => c.name === name)?.ref ?? null;
    return {
      ok: true,
      value: {
        suggestions: merchants.map((m) => ({
          id: m.id,
          ref: fits[m.merchant] ? refOf(fits[m.merchant] ?? "") : null,
        })),
      },
    } as never;
  });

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
    isCategoryConfirmed?: boolean;
    date?: string;
  } = {},
) => {
  day += 1;
  return prisma.transaction.create({
    data: {
      userId: data.userId ?? TEST_USER_ID,
      accountId,
      date: new Date(data.date ?? `2026-0${1 + (day % 9)}-1${day % 9}`),
      amount: data.amount ?? -4.2,
      description,
      categoryId: data.categoryId ?? null,
      isCategoryConfirmed: data.isCategoryConfirmed ?? true,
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

beforeEach(() => {
  ask.mockReset();
  configured.mockReset().mockReturnValue(true);
  jest.mocked(revalidatePath).mockClear();
});

describe("suggestCategoriesWithAi (integration)", () => {
  test("refuses when the switch is off, and sends nothing", async () => {
    const current = await account("Current");
    await row(current.id, "GREGGS 1234");

    await expect(suggestCategoriesWithAi({})).resolves.toEqual({
      status: "off",
    });
    expect(ask).not.toHaveBeenCalled();
  });

  test("refuses when the server has no Anthropic key, and sends nothing", async () => {
    await switchOn();
    configured.mockReturnValue(false);
    const current = await account("Current");
    await row(current.id, "GREGGS 1234");

    await expect(suggestCategoriesWithAi({})).resolves.toEqual({
      status: "off",
    });
    expect(ask).not.toHaveBeenCalled();
  });

  test("pencils the AI's category onto every row of the merchant, marked as the AI's", async () => {
    await switchOn();
    const current = await account("Current");
    await category("Eating out");
    const one = await row(current.id, "GREGGS 1234");
    const two = await row(current.id, "GREGGS 5678");
    const unknown = await row(current.id, "UNKNOWN LTD");
    answerWith({ greggs: "Eating out" });

    const result = await suggestCategoriesWithAi({});

    expect(result).toEqual({
      status: "done",
      suggested: 2,
      fromMemory: 0,
      noFit: 1,
      remaining: 0,
      asked: ["out:greggs", "out:unknown ltd"],
    });
    const eating = await prisma.category.findFirstOrThrow({
      where: { label: "Eating out" },
    });
    for (const id of [one.id, two.id]) {
      expect(await stored(id)).toEqual({
        categoryId: eating.id,
        isCategoryConfirmed: false,
        isCategorySuggestedByAi: true,
      });
    }
    expect((await stored(unknown.id)).categoryId).toBeNull();
  });

  test("sends merchant names without digits, and nothing about amounts, dates or accounts", async () => {
    await switchOn();
    const current = await account("Joint account");
    await category("Eating out");
    await row(current.id, "GREGGS 1234 LONDON", { amount: -98.76 });
    answerWith({});

    await suggestCategoriesWithAi({});

    const { user, system } = ask.mock.calls[0]?.[0] ?? { user: "", system: "" };
    expect(sent().merchants).toEqual([
      { id: "m1", merchant: "greggs london", direction: "out" },
    ]);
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

    await suggestCategoriesWithAi({});

    expect(sent().merchants.map((m) => m.merchant)).toEqual(["greggs"]);
    expect(JSON.stringify(ask.mock.calls)).not.toMatch(/smith|patel/i);
    expect((await stored(friend.id)).categoryId).toBeNull();
  });

  test("lets memory answer first, unmarked, and does not ask about it", async () => {
    await switchOn();
    const current = await account("Current");
    const groceries = await category("Groceries");
    await row(current.id, "ALDI 1", { categoryId: groceries.id });
    const fresh = await row(current.id, "ALDI 2");
    answerWith({});

    const result = await suggestCategoriesWithAi({});

    expect(result).toEqual({
      status: "done",
      suggested: 0,
      fromMemory: 1,
      noFit: 0,
      remaining: 0,
      asked: [],
    });
    expect(ask).not.toHaveBeenCalled();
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
    ask.mockImplementation(async ({ user }) => {
      await prisma.transaction.update({
        where: { id: tx.id },
        data: { categoryId: mine.id },
      });
      const { categories, merchants }: Sent = JSON.parse(user);
      return {
        ok: true,
        value: {
          suggestions: merchants.map((m) => ({
            id: m.id,
            ref: categories.find((c) => c.name === "Eating out")?.ref ?? null,
          })),
        },
      } as never;
    });

    const result = await suggestCategoriesWithAi({});

    expect(result).toMatchObject({ status: "done", suggested: 0 });
    expect(await stored(tx.id)).toEqual({
      categoryId: mine.id,
      isCategoryConfirmed: true,
      isCategorySuggestedByAi: false,
    });
  });

  test("never reads or touches another user's rows", async () => {
    await switchOn();
    await prisma.user.create({ data: { id: OTHER_USER } });
    const theirs = await account("Theirs", OTHER_USER);
    const other = await row(theirs.id, "GREGGS 9", { userId: OTHER_USER });
    await category("Eating out");
    answerWith({ greggs: "Eating out" });

    await expect(suggestCategoriesWithAi({})).resolves.toMatchObject({
      status: "done",
      suggested: 0,
    });
    expect(ask).not.toHaveBeenCalled();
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

    await suggestCategoriesWithAi({});

    expect(sent().merchants.map((m) => m.merchant)).toEqual(["greggs"]);
  });

  test("only asks about the batch it is given", async () => {
    await switchOn();
    const current = await account("Current");
    await category("Eating out");
    const batch = await prisma.importBatch.create({
      data: { userId: TEST_USER_ID, accountId: current.id },
    });
    await prisma.transaction.create({
      data: {
        userId: TEST_USER_ID,
        accountId: current.id,
        importBatchId: batch.id,
        date: new Date("2026-11-02"),
        amount: -3,
        description: "PRET 1",
      },
    });
    await row(current.id, "GREGGS 1");
    answerWith({});

    await suggestCategoriesWithAi({ batchId: batch.id });

    expect(sent().merchants.map((m) => m.merchant)).toEqual(["pret"]);
  });

  test("is limited after twenty calls a day, without calling Anthropic again", async () => {
    await switchOn();
    const current = await account("Current");
    await category("Eating out");
    await row(current.id, "GREGGS 1");
    answerWith({});
    for (let i = 0; i < 20; i += 1) await suggestCategoriesWithAi({});
    ask.mockClear();

    await expect(suggestCategoriesWithAi({})).resolves.toEqual({
      status: "limited",
      suggested: 0,
      fromMemory: 0,
    });
    expect(ask).not.toHaveBeenCalled();
  });

  // Memory runs before the limit is checked, so its writes are real even when
  // the AI is refused: the user is told about them and the budget is redrawn.
  test("reports and redraws rows memory filed even when the limit is reached", async () => {
    await switchOn();
    const current = await account("Current");
    const groceries = await category("Groceries");
    await row(current.id, "ALDI 1", { categoryId: groceries.id });
    const fresh = await row(current.id, "ALDI 2");
    await row(current.id, "GREGGS 1");
    exhaust("ai-suggest");

    await expect(suggestCategoriesWithAi({})).resolves.toEqual({
      status: "limited",
      suggested: 0,
      fromMemory: 1,
    });
    expect((await stored(fresh.id)).categoryId).toBe(groceries.id);
    expect(revalidatePath).toHaveBeenCalledWith("/budget");
    expect(revalidatePath).toHaveBeenCalledWith("/dashboard");
    expect(ask).not.toHaveBeenCalled();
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
      await category("Eating out");
      const tx = await row(current.id, "GREGGS 1");
      removeStore();
      answerWith({ greggs: "Eating out" });

      await expect(suggestCategoriesWithAi({})).resolves.toEqual({
        status: "failed",
        suggested: 0,
        fromMemory: 0,
      });
      expect(ask).not.toHaveBeenCalled();
      expect((await stored(tx.id)).categoryId).toBeNull();
    } finally {
      env.NODE_ENV = original;
    }
  });

  test("reports a failed call as failed, and changes no rows", async () => {
    await switchOn();
    const current = await account("Current");
    await category("Eating out");
    const tx = await row(current.id, "GREGGS 1");
    ask.mockResolvedValue({ ok: false, reason: "failed" });

    await expect(suggestCategoriesWithAi({})).resolves.toEqual({
      status: "failed",
      suggested: 0,
      fromMemory: 0,
    });
    expect((await stored(tx.id)).categoryId).toBeNull();
  });

  test("reports a refusal as no fit for every merchant sent", async () => {
    await switchOn();
    const current = await account("Current");
    await category("Eating out");
    await row(current.id, "GREGGS 1");
    await row(current.id, "PRET 1");
    ask.mockResolvedValue({ ok: false, reason: "refused" });

    await expect(suggestCategoriesWithAi({})).resolves.toEqual({
      status: "done",
      suggested: 0,
      fromMemory: 0,
      noFit: 2,
      remaining: 0,
      asked: ["out:greggs", "out:pret"],
    });
  });

  test("sends at most 100 merchants and says how many are left", async () => {
    await switchOn();
    const current = await account("Current");
    await category("Eating out");
    const letters = "abcdefghijklmnopqrstuvwxyz";
    await prisma.transaction.createMany({
      data: Array.from({ length: 120 }, (_, i) => ({
        userId: TEST_USER_ID,
        accountId: current.id,
        date: new Date("2026-11-02"),
        amount: -1,
        description: `SHOP ${letters[i % 26]}${letters[Math.floor(i / 26)]}`,
      })),
    });
    answerWith({});

    const result = await suggestCategoriesWithAi({});

    expect(sent().merchants).toHaveLength(100);
    expect(result).toMatchObject({ status: "done", remaining: 20 });
  });

  // A merchant with no fit stays uncategorised, so without this the next round
  // of the same press would send the same 100 again and never reach the rest.
  test("skips the merchants a previous round asked about, and says which it asked", async () => {
    await switchOn();
    const current = await account("Current");
    await row(current.id, "GREGGS 1234");
    await row(current.id, "PRET 77");
    await row(current.id, "PAYPAL REFUND", { amount: 5 });
    answerWith({});

    const first = await suggestCategoriesWithAi({});
    const second = await suggestCategoriesWithAi({
      skip: ["out:greggs", "in:paypal refund"],
    });

    expect(first).toMatchObject({
      asked: expect.arrayContaining([
        "out:greggs",
        "out:pret",
        "in:paypal refund",
      ]),
    });
    expect(sent(1).merchants.map((m) => m.merchant)).toEqual(["pret"]);
    expect(second).toMatchObject({ status: "done", asked: ["out:pret"] });
  });
});
