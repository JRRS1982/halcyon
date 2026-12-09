import type { AiRoundResult, AiSuggestResult } from "./aiSuggest";

// What the ledger says after asking for AI suggestions (ADR-005). A limit or
// a failure is always said as one: it must never read as "nothing to suggest".

/** The most calls one click of Suggest categories makes. */
export const MAX_AI_ROUNDS = 5;

const count = (n: number, one: string, many: string) =>
  `${n.toLocaleString("en-GB")} ${n === 1 ? one : many}`;

const filed = (result: { suggested: number; fromMemory: number }) => [
  result.suggested > 0 &&
    `${count(result.suggested, "row", "rows")} suggested by AI`,
  result.fromMemory > 0 &&
    `${count(result.fromMemory, "row", "rows")} filed from your history`,
];

const sentences = (parts: (string | false)[]) =>
  parts
    .filter(Boolean)
    .map((part) => `${part}.`)
    .join(" ");

export function aiNotice(result: AiSuggestResult): string {
  switch (result.status) {
    case "off":
      return "AI suggestions are switched off in Settings.";
    case "limited":
      return sentences([
        ...filed(result),
        "You've used today's AI suggestions",
        "Try again tomorrow",
      ]);
    case "failed":
      return sentences([
        ...filed(result),
        "Couldn't get AI suggestions just now",
      ]);
    case "done": {
      const text = sentences([
        ...filed(result),
        result.noFit > 0 &&
          `No fit for ${count(result.noFit, "merchant", "merchants")}`,
        result.remaining > 0 &&
          `${count(result.remaining, "merchant", "merchants")} left: press Suggest categories for more`,
      ]);
      return text || "No new suggestions.";
    }
    default: {
      const unreachable: never = result;
      return unreachable;
    }
  }
}

/**
 * Calls `call` while merchants remain, at most MAX_AI_ROUNDS times, and adds
 * the rounds up. The first limit or failure ends it and is what is reported,
 * with the rows filed before it, which are already on the ledger.
 */
export async function suggestInRounds(
  call: (skip: string[]) => Promise<AiRoundResult>,
): Promise<AiSuggestResult> {
  let asked: string[] = [];
  let total: Extract<AiSuggestResult, { status: "done" }> = {
    status: "done",
    suggested: 0,
    fromMemory: 0,
    noFit: 0,
    remaining: 0,
  };
  for (let round = 0; round < MAX_AI_ROUNDS; round += 1) {
    const result = await call(asked);
    if (result.status === "off") return result;
    if (result.status !== "done") {
      return {
        status: result.status,
        suggested: total.suggested + result.suggested,
        fromMemory: total.fromMemory + result.fromMemory,
      };
    }
    asked = [...asked, ...result.asked];
    total = {
      status: "done",
      suggested: total.suggested + result.suggested,
      fromMemory: total.fromMemory + result.fromMemory,
      noFit: total.noFit + result.noFit,
      remaining: result.remaining,
    };
    if (result.remaining === 0) break;
  }
  return total;
}
