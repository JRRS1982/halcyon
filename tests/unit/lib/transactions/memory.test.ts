// src/lib/transactions/memory.test.ts
import {
  buildCategoryHints,
  buildCategoryMemory,
  descriptionKey,
  pickerHints,
} from "@/lib/transactions/memory";

describe("descriptionKey", () => {
  test("case, whitespace and punctuation don't split a merchant", () => {
    expect(descriptionKey("TESCO  STORES")).toBe("tesco stores");
    expect(descriptionKey("tesco stores")).toBe("tesco stores");
    expect(descriptionKey("Tesco, Stores.")).toBe("tesco stores");
  });

  test("card-terminal reference numbers don't split a merchant", () => {
    expect(descriptionKey("TESCO STORES 3421")).toBe(
      descriptionKey("TESCO STORES 2211"),
    );
    expect(descriptionKey("PAYPAL *NETFLIX 35314369001")).toBe(
      descriptionKey("PAYPAL *NETFLIX 35319990002"),
    );
  });

  // Card payments name the town and country too, so without this one shop
  // seen in two towns needs filing twice and counts as two AI merchants.
  test("a card payment's town and country don't split a merchant", () => {
    expect(descriptionKey("PRET A MANGER          Bristol       GBR")).toBe(
      "pret a manger",
    );
    expect(descriptionKey("PRET A MANGER          LONDON        GBR")).toBe(
      "pret a manger",
    );
  });

  test("a description that is not a card record keeps every word", () => {
    expect(descriptionKey("Doe Brothers  & Co")).toBe("doe brothers co");
    expect(descriptionKey("AMAZON  UK")).toBe("amazon uk");
  });

  test("a description with no letters yields no key", () => {
    expect(descriptionKey("12345")).toBe("");
    expect(descriptionKey("  --- ")).toBe("");
  });
});

describe("buildCategoryMemory", () => {
  const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

  test("remembers the category a description last had", () => {
    const memory = buildCategoryMemory([
      {
        description: "TESCO STORES 1111",
        categoryId: "groceries",
        filedAt: day("2026-06-02"),
      },
      {
        description: "SHELL PETROL",
        categoryId: "travel",
        filedAt: day("2026-06-03"),
      },
    ]);
    expect(memory.get(descriptionKey("TESCO STORES 9999"))).toBe("groceries");
    expect(memory.get(descriptionKey("Shell Petrol"))).toBe("travel");
  });

  test("the most recent categorisation wins when the user changed their mind", () => {
    const memory = buildCategoryMemory([
      {
        description: "AMAZON",
        categoryId: "household",
        filedAt: day("2026-05-01"),
      },
      {
        description: "AMAZON",
        categoryId: "gifts",
        filedAt: day("2026-07-01"),
      },
      {
        description: "AMAZON",
        categoryId: "household",
        filedAt: day("2026-06-01"),
      },
    ]);
    expect(memory.get("amazon")).toBe("gifts");
  });

  // A user who corrects last month's row, not this month's, expects the next
  // import to follow the correction.
  test("the latest filing wins, not the row with the latest transaction date", () => {
    const memory = buildCategoryMemory([
      {
        description: "TESCO STORES 2222",
        categoryId: "eating out",
        filedAt: day("2026-10-01"),
      },
      {
        description: "TESCO STORES 1111",
        categoryId: "groceries",
        filedAt: day("2026-10-20"),
      },
    ]);
    expect(memory.get("tesco stores")).toBe("groceries");
  });

  test("a keyless description is never remembered", () => {
    const memory = buildCategoryMemory([
      { description: "12345", categoryId: "misc", filedAt: day("2026-06-01") },
    ]);
    expect(memory.size).toBe(0);
  });

  test("an unknown description has no suggestion", () => {
    const memory = buildCategoryMemory([
      {
        description: "TESCO",
        categoryId: "groceries",
        filedAt: day("2026-06-01"),
      },
    ]);
    expect(memory.get(descriptionKey("BRAND NEW PLACE"))).toBeUndefined();
  });
});

describe("buildCategoryHints", () => {
  const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
  const history = [
    {
      description: "TESCO 1",
      categoryId: "groceries",
      filedAt: day("2026-09-01"),
    },
    {
      description: "TESCO 2",
      categoryId: "household",
      filedAt: day("2026-10-28"),
    },
    { description: "SHELL", categoryId: "travel", filedAt: day("2026-10-01") },
  ];

  test("gives each asked merchant its latest category and that filing's date", () => {
    expect(buildCategoryHints(history, ["tesco"])).toEqual({
      tesco: { categoryId: "household", lastFiled: "2026-10-28" },
    });
  });

  test("leaves out merchants with no history and the empty key", () => {
    expect(buildCategoryHints(history, ["new place", ""])).toEqual({});
  });
});

describe("pickerHints", () => {
  const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
  const filed = (
    categoryId: string,
    date: string,
    isCategoryConfirmed = true,
  ) => ({
    description: `SHOP ${categoryId}`,
    categoryId,
    date: day(date),
    filedAt: day(date),
    isCategoryConfirmed,
  });

  test("recent picks are the latest distinct confirmed categories by transaction date", () => {
    // Out of order on purpose: recency is the row's date, not its position.
    const { recentIds } = pickerHints(
      [
        filed("a", "2026-10-01"),
        filed("d", "2026-10-05"),
        filed("b", "2026-10-02"),
        filed("a", "2026-10-03"),
        filed("c", "2026-10-04"),
        filed("e", "2026-09-01"),
      ],
      [],
    );
    expect(recentIds).toEqual(["d", "c", "a", "b"]);
  });

  test("a pencilled suggestion is not a pick", () => {
    const { recentIds } = pickerHints(
      [filed("kept", "2026-10-01"), filed("pencilled", "2026-10-09", false)],
      [],
    );
    expect(recentIds).toEqual(["kept"]);
  });

  test("suggests for the page's merchants from every categorised row, pencilled too", () => {
    const { suggestions } = pickerHints(
      [filed("groceries", "2026-10-28", false)],
      ["SHOP GROCERIES 9", "NEW PLACE"],
    );
    expect(suggestions).toEqual({
      "shop groceries": { categoryId: "groceries", lastFiled: "2026-10-28" },
    });
  });
});
