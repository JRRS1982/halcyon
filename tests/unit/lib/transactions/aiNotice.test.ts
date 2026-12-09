// What the user is told after asking the AI. If this is wrong, a failed call
// or a spent allowance reads as "no suggestions", which the owner ruled out.

import {
  aiNotice,
  MAX_AI_ROUNDS,
  suggestInRounds,
} from "@/lib/transactions/aiNotice";
import type {
  AiRoundResult,
  AiSuggestResult,
} from "@/lib/transactions/aiSuggest";

const done = (
  over: Partial<Extract<AiSuggestResult, { status: "done" }>> = {},
): AiSuggestResult => ({
  status: "done",
  suggested: 0,
  fromMemory: 0,
  noFit: 0,
  remaining: 0,
  ...over,
});

const round = (
  over: Partial<Extract<AiRoundResult, { status: "done" }>> = {},
): AiRoundResult => ({
  status: "done",
  suggested: 0,
  fromMemory: 0,
  noFit: 0,
  remaining: 0,
  asked: [],
  ...over,
});

describe("aiNotice", () => {
  test("says when today's allowance is spent", () => {
    expect(aiNotice({ status: "limited", suggested: 0, fromMemory: 0 })).toBe(
      "You've used today's AI suggestions. Try again tomorrow.",
    );
  });

  test("says when the call failed", () => {
    expect(aiNotice({ status: "failed", suggested: 0, fromMemory: 0 })).toBe(
      "Couldn't get AI suggestions just now.",
    );
  });

  test("says when the switch is off", () => {
    expect(aiNotice({ status: "off" })).toBe(
      "AI suggestions are switched off in Settings.",
    );
  });

  test("counts rows suggested and merchants with no fit", () => {
    expect(aiNotice(done({ suggested: 12, noFit: 3 }))).toBe(
      "12 rows suggested by AI. No fit for 3 merchants.",
    );
    expect(aiNotice(done({ suggested: 1, noFit: 1 }))).toBe(
      "1 row suggested by AI. No fit for 1 merchant.",
    );
  });

  test("names the rows memory filed instead", () => {
    expect(aiNotice(done({ fromMemory: 2 }))).toBe(
      "2 rows filed from your history.",
    );
  });

  // Rows already filed before a limit or failure are on the ledger; saying
  // only "limit reached" would hide them.
  test("names what was filed before a limit or failure", () => {
    expect(aiNotice({ status: "limited", suggested: 0, fromMemory: 2 })).toBe(
      "2 rows filed from your history. You've used today's AI suggestions. Try again tomorrow.",
    );
    expect(aiNotice({ status: "failed", suggested: 3, fromMemory: 0 })).toBe(
      "3 rows suggested by AI. Couldn't get AI suggestions just now.",
    );
  });

  // The import asks once; the rest of a big statement waits for the button.
  test("says how many merchants are left for another go", () => {
    expect(aiNotice(done({ suggested: 5, remaining: 20 }))).toBe(
      "5 rows suggested by AI. 20 merchants left: press Suggest categories for more.",
    );
  });

  test("says so when there was nothing to suggest", () => {
    expect(aiNotice(done())).toBe("No new suggestions.");
  });
});

describe("suggestInRounds", () => {
  test("asks again while merchants remain, and adds the rounds up", async () => {
    const call = jest
      .fn<Promise<AiRoundResult>, [string[]]>()
      .mockResolvedValueOnce(round({ suggested: 5, noFit: 1, remaining: 30 }))
      .mockResolvedValueOnce(round({ suggested: 4, fromMemory: 1 }));

    await expect(suggestInRounds(call)).resolves.toEqual(
      done({ suggested: 9, noFit: 1, fromMemory: 1, remaining: 0 }),
    );
    expect(call).toHaveBeenCalledTimes(2);
  });

  // Each call spends from a daily allowance and the app's monthly cap.
  test("stops after five rounds even with merchants left", async () => {
    const call = jest
      .fn<Promise<AiRoundResult>, [string[]]>()
      .mockResolvedValue(round({ suggested: 1, remaining: 500 }));

    await expect(suggestInRounds(call)).resolves.toMatchObject({
      suggested: 5,
      remaining: 500,
    });
    expect(call).toHaveBeenCalledTimes(MAX_AI_ROUNDS);
    expect(MAX_AI_ROUNDS).toBe(5);
  });

  // Merchants with no fit stay uncategorised; unskipped, every round of one
  // press would send the same ones again.
  test("tells each round which merchants earlier rounds asked about", async () => {
    const call = jest
      .fn<Promise<AiRoundResult>, [string[]]>()
      .mockResolvedValueOnce(round({ asked: ["out:a"], remaining: 2 }))
      .mockResolvedValueOnce(round({ asked: ["out:b"], remaining: 1 }))
      .mockResolvedValueOnce(round({ asked: ["out:c"] }));

    await suggestInRounds(call);

    expect(call.mock.calls).toEqual([[[]], [["out:a"]], [["out:a", "out:b"]]]);
  });

  test("stops at the first limit or failure and reports it", async () => {
    const call = jest
      .fn<Promise<AiRoundResult>, [string[]]>()
      .mockResolvedValueOnce(round({ suggested: 3, remaining: 10 }))
      .mockResolvedValueOnce({
        status: "limited",
        suggested: 0,
        fromMemory: 1,
      });

    await expect(suggestInRounds(call)).resolves.toEqual({
      status: "limited",
      suggested: 3,
      fromMemory: 1,
    });
    expect(call).toHaveBeenCalledTimes(2);
  });
});
