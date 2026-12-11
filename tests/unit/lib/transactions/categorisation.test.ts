// A transaction's categorisation and the five columns it is stored in. If any
// of this is wrong, a user's choice is stored as something else (an approval
// lost, a pencil shown as approved, an AI guess shown as the user's own), or
// category memory learns from a guess the user never approved.

import {
  approve,
  type Categorisation,
  type CategorisationColumns,
  choose,
  clear,
  fromColumns,
  fromTag,
  isEmpty,
  isLearnable,
  markTransfer,
  noFit,
  pencil,
  toColumns,
  toTag,
  withdraw,
} from "@/lib/transactions/categorisation";

const FOOD = "c-food";
const SAVINGS = "a-savings";
const AT = new Date("2026-12-01T10:00:00.000Z");

const EMPTY_ROW: CategorisationColumns = {
  categoryId: null,
  transferAccountId: null,
  isCategoryConfirmed: true,
  isCategorySuggestedByAi: false,
  aiNoFitAt: null,
};

const row = (columns: Partial<CategorisationColumns>) => ({
  ...EMPTY_ROW,
  ...columns,
});

const EVERY_STATE: Categorisation[] = [
  { kind: "none", noFitAt: null },
  { kind: "none", noFitAt: AT },
  { kind: "pencilled", categoryId: FOOD, by: "memory" },
  { kind: "pencilled", categoryId: FOOD, by: "ai" },
  { kind: "approved", categoryId: FOOD, suggestedByAi: false },
  { kind: "approved", categoryId: FOOD, suggestedByAi: true },
  { kind: "transfer", accountId: SAVINGS },
];

describe("transitions", () => {
  test("choosing a category approves it as the user's, not the AI's", () => {
    expect(choose(FOOD)).toEqual({
      kind: "approved",
      categoryId: FOOD,
      suggestedByAi: false,
    });
  });

  test("choosing no category leaves the row empty", () => {
    expect(choose(null)).toEqual({ kind: "none", noFitAt: null });
  });

  test("marking a transfer points the row at the other account", () => {
    expect(markTransfer(SAVINGS)).toEqual({
      kind: "transfer",
      accountId: SAVINGS,
    });
  });

  test("a pencil records who suggested it", () => {
    expect(pencil(FOOD, "memory")).toEqual({
      kind: "pencilled",
      categoryId: FOOD,
      by: "memory",
    });
    expect(pencil(FOOD, "ai")).toEqual({
      kind: "pencilled",
      categoryId: FOOD,
      by: "ai",
    });
  });

  test("no fit leaves the row empty with when the AI found nothing", () => {
    expect(noFit(AT)).toEqual({ kind: "none", noFitAt: AT });
  });

  test("clearing leaves the row empty with no no-fit date", () => {
    expect(clear()).toEqual({ kind: "none", noFitAt: null });
  });

  // If approval dropped the AI flag, the Approve button would stop saying the
  // AI suggested the category the moment the user agreed with it.
  test("approving a pencil keeps who suggested it", () => {
    expect(approve(pencil(FOOD, "ai"))).toEqual({
      kind: "approved",
      categoryId: FOOD,
      suggestedByAi: true,
    });
    expect(approve(pencil(FOOD, "memory"))).toEqual({
      kind: "approved",
      categoryId: FOOD,
      suggestedByAi: false,
    });
  });

  test("approving anything but a pencil changes nothing", () => {
    for (const state of EVERY_STATE.filter((s) => s.kind !== "pencilled")) {
      expect(approve(state)).toEqual(state);
    }
  });

  test("withdrawing an approval puts the category back in pencil, keeping who suggested it", () => {
    expect(withdraw(choose(FOOD))).toEqual(pencil(FOOD, "memory"));
    expect(withdraw(approve(pencil(FOOD, "ai")))).toEqual(pencil(FOOD, "ai"));
  });

  test("withdrawing anything but an approval changes nothing", () => {
    for (const state of EVERY_STATE.filter((s) => s.kind !== "approved")) {
      expect(withdraw(state)).toEqual(state);
    }
  });
});

describe("toColumns", () => {
  test("an empty row is unconfirmed by nothing: confirmed, not the AI's", () => {
    expect(toColumns(clear())).toEqual(EMPTY_ROW);
    expect(toColumns(noFit(AT))).toEqual(row({ aiNoFitAt: AT }));
  });

  test("a pencil is unconfirmed, and the AI's only when the AI suggested it", () => {
    expect(toColumns(pencil(FOOD, "memory"))).toEqual(
      row({ categoryId: FOOD, isCategoryConfirmed: false }),
    );
    expect(toColumns(pencil(FOOD, "ai"))).toEqual(
      row({
        categoryId: FOOD,
        isCategoryConfirmed: false,
        isCategorySuggestedByAi: true,
      }),
    );
  });

  test("an approval is confirmed and keeps the AI flag", () => {
    expect(toColumns(choose(FOOD))).toEqual(row({ categoryId: FOOD }));
    expect(toColumns(approve(pencil(FOOD, "ai")))).toEqual(
      row({ categoryId: FOOD, isCategorySuggestedByAi: true }),
    );
  });

  // Category and transfer are mutually exclusive: a transfer never keeps a
  // category, an AI flag, or a no-fit date.
  test("a transfer holds only the account", () => {
    expect(toColumns(markTransfer(SAVINGS))).toEqual(
      row({ transferAccountId: SAVINGS }),
    );
  });

  test("every state survives a trip through the columns", () => {
    for (const state of EVERY_STATE) {
      expect(fromColumns(toColumns(state))).toEqual(state);
    }
  });
});

// Every combination the five columns can hold, including ones no write site
// produces today, maps to exactly one state.
describe("fromColumns", () => {
  const cases: [string, Partial<CategorisationColumns>, Categorisation][] = [
    ["an empty row", {}, clear()],
    ["an empty row the AI found no fit for", { aiNoFitAt: AT }, noFit(AT)],
    // Nothing approves an unconfirmed row with no category: it is empty.
    [
      "an empty row stored unconfirmed",
      { isCategoryConfirmed: false },
      clear(),
    ],
    [
      "an empty row stored as the AI's",
      { isCategorySuggestedByAi: true, isCategoryConfirmed: false },
      clear(),
    ],
    [
      "an approved category",
      { categoryId: FOOD },
      { kind: "approved", categoryId: FOOD, suggestedByAi: false },
    ],
    [
      "an approved AI suggestion",
      { categoryId: FOOD, isCategorySuggestedByAi: true },
      { kind: "approved", categoryId: FOOD, suggestedByAi: true },
    ],
    [
      "a memory pencil",
      { categoryId: FOOD, isCategoryConfirmed: false },
      pencil(FOOD, "memory"),
    ],
    [
      "an AI pencil",
      {
        categoryId: FOOD,
        isCategoryConfirmed: false,
        isCategorySuggestedByAi: true,
      },
      pencil(FOOD, "ai"),
    ],
    // A no-fit date is only meaningful on an empty row.
    [
      "a category with a stale no-fit date",
      { categoryId: FOOD, aiNoFitAt: AT },
      choose(FOOD),
    ],
    ["a transfer", { transferAccountId: SAVINGS }, markTransfer(SAVINGS)],
    [
      "a transfer stored unconfirmed and as the AI's",
      {
        transferAccountId: SAVINGS,
        isCategoryConfirmed: false,
        isCategorySuggestedByAi: true,
        aiNoFitAt: AT,
      },
      markTransfer(SAVINGS),
    ],
    // The ledger shows a row holding both as the transfer.
    [
      "a row holding both a category and a transfer",
      { categoryId: FOOD, transferAccountId: SAVINGS },
      markTransfer(SAVINGS),
    ],
  ];

  test.each(cases)("%s", (_name, columns, expected) => {
    expect(fromColumns(row(columns))).toEqual(expected);
  });
});

describe("tags (the four columns the ledger's rows carry)", () => {
  test("a tag is the columns without the no-fit date", () => {
    expect(toTag(noFit(AT))).toEqual({
      categoryId: null,
      transferAccountId: null,
      isCategoryConfirmed: true,
      isCategorySuggestedByAi: false,
    });
  });

  test("a tag reads as the state it was written from, without a no-fit date", () => {
    for (const state of EVERY_STATE.filter((s) => s.kind !== "none")) {
      expect(fromTag(toTag(state))).toEqual(state);
    }
    expect(fromTag(toTag(noFit(AT)))).toEqual(clear());
  });
});

describe("predicates", () => {
  // ADR-005: an unapproved AI guess is the AI's, not the user's filing.
  test("memory learns from approvals and its own pencils, never an unapproved AI guess", () => {
    expect(EVERY_STATE.filter(isLearnable)).toEqual([
      pencil(FOOD, "memory"),
      choose(FOOD),
      approve(pencil(FOOD, "ai")),
    ]);
  });

  test("only a row with neither a category nor a transfer is empty", () => {
    expect(EVERY_STATE.filter(isEmpty)).toEqual([clear(), noFit(AT)]);
  });
});
