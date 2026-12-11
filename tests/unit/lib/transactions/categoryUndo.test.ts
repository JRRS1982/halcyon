// The Undo after a category change in the ledger: what it remembers about
// each row, what it puts back, and what the corner message says. If any of
// this is wrong, a user's Undo puts a row back as something it never was, or
// the message claims a change that did not happen.

import { choose, markTransfer, toTag } from "@/lib/transactions/categorisation";
import {
  changeNotice,
  keepRows,
  recordChanges,
  restoredTags,
  undoNotice,
} from "@/lib/transactions/categoryUndo";

const GROCERIES = "c-groceries";
const SAVINGS = "a-savings";

describe("recordChanges", () => {
  // If the AI mark were dropped here, Undo after re-filing an AI suggestion
  // would bring the category back as if the user's own history had chosen it.
  test("remembers an AI suggestion as the AI's, so Undo puts the AI pencil back", () => {
    const [change] = recordChanges(
      [
        {
          id: "t1",
          categoryId: "c-eating",
          transferAccountId: null,
          isCategoryConfirmed: false,
          isCategorySuggestedByAi: true,
        },
      ],
      choose(GROCERIES),
    );
    expect(change?.before.isCategorySuggestedByAi).toBe(true);
    expect(change?.after.isCategorySuggestedByAi).toBe(false);
  });

  test("remembers a pencilled category as pencilled, so Undo puts the pencil back", () => {
    const changes = recordChanges(
      [
        {
          id: "t1",
          categoryId: "c-eating",
          transferAccountId: null,
          isCategoryConfirmed: false,
          isCategorySuggestedByAi: false,
        },
      ],
      choose(GROCERIES),
    );
    expect(changes).toEqual([
      {
        id: "t1",
        before: {
          categoryId: "c-eating",
          transferAccountId: null,
          isCategoryConfirmed: false,
          isCategorySuggestedByAi: false,
        },
        after: {
          categoryId: GROCERIES,
          transferAccountId: null,
          isCategoryConfirmed: true,
          isCategorySuggestedByAi: false,
        },
      },
    ]);
  });

  test("an uncategorised row is remembered as confirmed, the only way it can be stored back", () => {
    const [change] = recordChanges(
      [
        {
          id: "t1",
          categoryId: null,
          transferAccountId: null,
          isCategoryConfirmed: false,
          isCategorySuggestedByAi: false,
        },
      ],
      markTransfer(SAVINGS),
    );
    expect(change?.before).toEqual({
      categoryId: null,
      transferAccountId: null,
      isCategoryConfirmed: true,
      isCategorySuggestedByAi: false,
    });
    expect(change?.after).toEqual({
      categoryId: null,
      transferAccountId: SAVINGS,
      isCategoryConfirmed: true,
      isCategorySuggestedByAi: false,
    });
  });

  test("clearing a category is a change to uncategorised", () => {
    expect(toTag(choose(null))).toEqual({
      categoryId: null,
      transferAccountId: null,
      isCategoryConfirmed: true,
      isCategorySuggestedByAi: false,
    });
  });
});

describe("restoredTags", () => {
  test("puts back only the rows the server restored", () => {
    const changes = recordChanges(
      [
        {
          id: "t1",
          categoryId: null,
          transferAccountId: SAVINGS,
          isCategoryConfirmed: true,
          isCategorySuggestedByAi: false,
        },
        {
          id: "t2",
          categoryId: null,
          transferAccountId: null,
          isCategoryConfirmed: true,
          isCategorySuggestedByAi: false,
        },
      ],
      choose(GROCERIES),
    );
    expect(restoredTags(changes, ["t1"])).toEqual([
      {
        id: "t1",
        categoryId: null,
        transferAccountId: SAVINGS,
        isCategoryConfirmed: true,
        isCategorySuggestedByAi: false,
      },
    ]);
  });
});

describe("changeNotice", () => {
  test("names the row when one changed", () => {
    expect(changeNotice(["TESCO STORES 3021"], "Groceries")).toEqual({
      lead: "TESCO STORES 3021",
      text: "→ Groceries",
      keepLabel: "Keep TESCO STORES 3021 as Groceries",
    });
  });

  test("counts the rows when several changed", () => {
    expect(changeNotice(["A", "B", "C"], "Transfer to Savings")).toEqual({
      lead: "3 rows",
      text: "→ Transfer to Savings",
      keepLabel: "Keep 3 rows as Transfer to Savings",
    });
  });
});

describe("undoNotice", () => {
  test.each([
    [1, 0, "Undone. The row is back as it was."],
    [3, 0, "Undone. 3 rows are back as they were."],
    [
      2,
      1,
      "Undone. 2 rows are back as they were. 1 row was changed since and kept its newer change.",
    ],
    [
      1,
      2,
      "Undone. The row is back as it was. 2 rows were changed since and kept their newer change.",
    ],
    [0, 1, "Nothing undone: the row was changed since."],
    [0, 4, "Nothing undone: the rows were changed since."],
  ])("%i restored, %i skipped", (restored, skipped, text) => {
    expect(undoNotice(restored, skipped)).toBe(text);
  });
});

describe("keepRows", () => {
  const r = (id: string, label = id) => ({ id, label });

  test("a kept row the page stopped listing stays where it was", () => {
    expect(
      keepRows([r("a"), r("b"), r("c")], [r("a"), r("c")], new Set(["b"])),
    ).toEqual([r("a"), r("b"), r("c")]);
  });

  test("a listed row takes the page's fresh copy", () => {
    expect(keepRows([r("a", "old")], [r("a", "new")], new Set(["a"]))).toEqual([
      r("a", "new"),
    ]);
  });

  test("a row neither listed nor kept goes", () => {
    expect(keepRows([r("a"), r("b")], [r("a")], new Set())).toEqual([r("a")]);
  });

  test("rows the page newly lists join at the end, so none is passed over", () => {
    expect(
      keepRows([r("a"), r("b")], [r("a"), r("d")], new Set(["b"])),
    ).toEqual([r("a"), r("b"), r("d")]);
  });

  test("with nothing kept the page is taken as it is, in its own order", () => {
    expect(keepRows([r("a"), r("b")], [r("b"), r("a")], new Set())).toEqual([
      r("b"),
      r("a"),
    ]);
  });
});
