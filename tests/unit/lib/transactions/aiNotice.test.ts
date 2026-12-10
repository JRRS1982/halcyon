// What the user is told when they ask the AI and when it finishes. If this is
// wrong, a failed call or a spent allowance reads as "no suggestions", which
// the owner ruled out, or the user is asked to fix what only the owner can.

import {
  asStopReason,
  type RunSummary,
  runNotice,
  startNotice,
} from "@/lib/transactions/aiNotice";

const finished = (over: Partial<RunSummary> = {}): RunSummary => ({
  isFinished: true,
  suggested: 0,
  fromMemory: 0,
  noFit: 0,
  stopReason: null,
  ...over,
});

describe("startNotice", () => {
  test("says nothing once a run has started, since the dots show it", () => {
    expect(
      startNotice({ status: "started", runId: "r", fromMemory: 3 }),
    ).toBeNull();
  });

  test("points to Settings when the switch is off", () => {
    expect(startNotice({ status: "off" })).toBe(
      "AI suggestions are switched off. You can turn them on in Settings.",
    );
  });

  test("says a run is already going rather than starting another", () => {
    expect(startNotice({ status: "running", runId: "r" })).toBe(
      "Suggestions are already on their way.",
    );
  });

  test("reports rows memory filled when the AI had nothing left to do", () => {
    expect(startNotice({ status: "nothing", fromMemory: 2 })).toBe(
      "Filled 2 rows from your history.",
    );
  });

  test("says there was nothing to suggest when memory filled nothing either", () => {
    expect(startNotice({ status: "nothing", fromMemory: 0 })).toBe(
      "There's nothing new for the AI to suggest.",
    );
  });

  test("says when today's allowance is spent, after what memory filled", () => {
    expect(
      startNotice({ status: "stopped", reason: "limited", fromMemory: 1 }),
    ).toBe(
      "Filled 1 row from your history. That's today's AI suggestions used. You can ask again tomorrow.",
    );
  });

  test.each([
    ["paused", "AI suggestions are paused for now."],
    ["failed", "We couldn't reach the AI just now."],
    ["unavailable", "AI suggestions aren't working right now."],
  ] as const)(
    "says a %s stop as one, never as nothing to suggest",
    (reason, text) => {
      const notice = startNotice({ status: "stopped", reason, fromMemory: 0 });

      expect(notice).toContain(text);
      expect(notice).not.toContain("nothing new");
    },
  );
});

describe("runNotice", () => {
  test("asks the user to check the pencilled suggestions", () => {
    expect(runNotice(finished({ suggested: 1 }))).toBe(
      "Suggested categories for 1 row. Check the pencilled ones and approve them.",
    );
  });

  test("reports AI picks, memory and no fit together", () => {
    expect(
      runNotice(finished({ suggested: 1200, fromMemory: 3, noFit: 2 })),
    ).toBe(
      "Suggested categories for 1,200 rows. Check the pencilled ones and approve them. Filled 3 rows from your history. 2 merchants had no good fit and are left for you.",
    );
  });

  test("explains no fit on its own without counting merchants", () => {
    expect(runNotice(finished({ noFit: 4 }))).toBe(
      "The AI couldn't find a good fit for these, so they're left for you to choose.",
    );
  });

  // A run that placed some rows then failed must say how to finish the rest.
  test("offers to finish a run that stopped part way", () => {
    expect(
      runNotice(finished({ suggested: 5, stopReason: "failed" })),
    ).toContain(
      "The AI stopped responding part way. Press Suggest categories to finish.",
    );
  });

  test("says a run that failed outright as a failure", () => {
    expect(runNotice(finished({ stopReason: "failed" }))).toBe(
      "We couldn't reach the AI just now. Try again in a minute.",
    );
  });

  test("never asks the user to fix the owner's account", () => {
    const notice = runNotice(finished({ stopReason: "unavailable" }));

    expect(notice).toBe(
      "AI suggestions aren't working right now. Your own history still fills in what it knows.",
    );
  });

  test("says no new suggestions when nothing happened", () => {
    expect(runNotice(finished())).toBe("No new suggestions.");
  });
});

describe("asStopReason", () => {
  test("reads a stored reason and rejects anything else", () => {
    expect(asStopReason("paused")).toBe("paused");
    expect(asStopReason("exploded")).toBeNull();
    expect(asStopReason(null)).toBeNull();
  });
});
