// What the ledger says about AI suggestions (ADR-005): once when a run is
// asked for, and once when it finishes. A limit or a failure is always said as
// one, never as "nothing to suggest", and nothing here blames the user or asks
// them to fix what only the owner can.

export const STOP_REASONS = [
  "limited", // this user's daily allowance
  "paused", // the app-wide spend cap
  "failed", // timeout, outage, limit store down, a killed run
  "unavailable", // the owner's account: no credit, bad key
] as const;
export type StopReason = (typeof STOP_REASONS)[number];

export const asStopReason = (value: string | null): StopReason | null =>
  STOP_REASONS.find((reason) => reason === value) ?? null;

export type StartResult =
  | { status: "off" }
  | { status: "running"; runId: string }
  | { status: "nothing"; fromMemory: number }
  | { status: "stopped"; reason: StopReason; fromMemory: number }
  | { status: "started"; runId: string; fromMemory: number };

export type RunSummary = {
  isFinished: boolean;
  suggested: number;
  fromMemory: number;
  noFit: number;
  stopReason: StopReason | null;
};

const count = (n: number, one: string, many: string) =>
  `${n.toLocaleString("en-GB")} ${n === 1 ? one : many}`;

const fromHistory = (rows: number) =>
  rows > 0 && `Filled ${count(rows, "row", "rows")} from your history.`;

const sentences = (parts: (string | false)[]) =>
  parts.filter(Boolean).join(" ");

const STOPPED: Record<StopReason, string> = {
  limited: "That's today's AI suggestions used. You can ask again tomorrow.",
  paused:
    "AI suggestions are paused for now. Your own history still fills in what it knows.",
  failed: "We couldn't reach the AI just now. Try again in a minute.",
  unavailable:
    "AI suggestions aren't working right now. Your own history still fills in what it knows.",
};

/** What to say as a run is asked for; null once it has started. */
export function startNotice(result: StartResult): string | null {
  switch (result.status) {
    case "started":
      return null;
    case "off":
      return "AI suggestions are switched off. You can turn them on in Settings.";
    case "running":
      return "Suggestions are already on their way.";
    case "nothing":
      return (
        fromHistory(result.fromMemory) ||
        "There's nothing new for the AI to suggest."
      );
    case "stopped":
      return sentences([
        fromHistory(result.fromMemory),
        STOPPED[result.reason],
      ]);
    default: {
      const unreachable: never = result;
      return unreachable;
    }
  }
}

/** What to say once a run has finished. */
export function runNotice(run: RunSummary): string {
  const { suggested, fromMemory, noFit, stopReason } = run;
  const text = sentences([
    suggested > 0 &&
      `Suggested categories for ${count(suggested, "row", "rows")}. Check the pencilled ones and approve them.`,
    fromHistory(fromMemory),
    noFit > 0 &&
      (suggested > 0
        ? `${count(noFit, "merchant", "merchants")} had no good fit and ${noFit === 1 ? "is" : "are"} left for you.`
        : "The AI couldn't find a good fit for these, so they're left for you to choose."),
    stopReason === "failed" && suggested > 0
      ? "The AI stopped responding part way. Press Suggest categories to finish."
      : stopReason !== null && STOPPED[stopReason],
  ]);
  return text || "No new suggestions.";
}
