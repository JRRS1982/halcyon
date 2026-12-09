import {
  answerSchema,
  buildPrompt,
  groupMerchants,
  looksLikePersonalPayment,
  MAX_AI_MERCHANTS_PER_CALL,
  readAnswer,
} from "@/lib/transactions/aiSuggest";
import type { LedgerCategory } from "@/lib/transactions/server";

const categories: LedgerCategory[] = [
  { id: "id-salary", label: "Salary", type: "INCOME", section: "Salary" },
  { id: "id-food", label: "Eating out", type: "EXPENSE", section: "Variable" },
  { id: "id-shop", label: "Groceries", type: "EXPENSE", section: "Variable" },
];

const row = (id: string, description: string, amount = -5) => ({
  id,
  description,
  amount,
  extra: null,
});

// If this is wrong, a payment to a named person (a friend, a cleaner, a
// relative) is sent to Anthropic: personal data the ADR promises never leaves.
describe("looksLikePersonalPayment", () => {
  test.each([
    "FASTER PAYMENT TO J SMITH",
    "Faster Payments Receipt ref MUM",
    "SMITH J FPO 1234",
    "FPI JANE DOE 0099",
    "BANK TRANSFER TO SAVINGS",
    "TFR 20-11-22 12345678",
    "Transfer from John Smith",
    "STANDING ORDER RENT",
    "STO LANDLORD",
    "S/O J BLOGGS",
    "BGC J BLOGGS",
    "Bank Giro Credit",
    "BACS JOHN SMITH",
    "To Jane Doe",
    "From Jane Doe",
    "Payment to Jane Doe",
    "Payment from John",
    "Paym J SMITH",
    "MR J SMITH",
    "Mrs Jane Doe",
    "DR A PATEL",
    "J SMITH",
    "J R SMITH 1234",
  ])("treats %p as a person-to-person payment", (description) => {
    expect(looksLikePersonalPayment({ description, extra: null })).toBe(true);
  });

  test.each([
    "TESCO STORES 3421",
    "GREGGS 1234",
    "COSTA COFFEE",
    "AMAZON.CO.UK*AB12",
    "TFL TRAVEL CH",
    "SAINSBURYS S/MKTS",
    "M&S SIMPLY FOOD",
    "NETFLIX.COM",
    "Tomato Kitchen",
    "Payment - thank you",
  ])("treats %p as a merchant", (description) => {
    expect(looksLikePersonalPayment({ description, extra: null })).toBe(false);
  });

  // A bank often shows a payment to a friend as just their name.
  test.each([
    "JANE DOE",
    "JOHN SMITH 1234",
    "Sarah O'Neil",
    "ALEX MORGAN",
    "PRIYA PATEL REF 12",
    "MOHAMMED ALI KHAN",
  ])("treats the bare name %p as a person-to-person payment", (description) => {
    expect(looksLikePersonalPayment({ description, extra: null })).toBe(true);
  });

  // The name rule needs a common first name and a short description, so a
  // merchant that is two plain capitalised words still goes to the AI. Names
  // that are also ordinary words (Will, Rose, Max, Jack) are not on the list.
  test.each([
    "BRITISH GAS",
    "SHELL PETROL",
    "ROSE GARDEN CAFE",
    "MAX FASHIONS",
    "JACK WILLS",
    "PURE GYM",
    "SARAH'S FLORIST",
  ])("does not treat %p as a name", (description) => {
    expect(looksLikePersonalPayment({ description, extra: null })).toBe(false);
  });

  // The accepted cost of a broad rule: a shop named after its founder is held
  // back, and memory files it once the user has filed one.
  test("holds back a merchant that is only a person's name", () => {
    expect(
      looksLikePersonalPayment({ description: "JOHN LEWIS", extra: null }),
    ).toBe(true);
  });

  // A kept CSV column such as Type: "FPO" marks the payment even when the
  // description is only a name the rules above cannot see.
  test("reads the payment type from kept CSV columns", () => {
    expect(
      looksLikePersonalPayment({
        description: "ALEX MORGAN",
        extra: { Type: "FPO", Reference: "000123" },
      }),
    ).toBe(true);
    expect(
      looksLikePersonalPayment({
        description: "TESCO STORES",
        extra: { Type: "DEB" },
      }),
    ).toBe(false);
  });
});

describe("groupMerchants", () => {
  test("groups one merchant across reference digits", () => {
    const groups = groupMerchants([
      row("a", "TESCO STORES 3421"),
      row("b", "TESCO STORES 2211"),
    ]);

    expect(groups).toEqual([
      {
        merchant: "tesco stores",
        direction: "out",
        transactionIds: ["a", "b"],
      },
    ]);
  });

  // A refund is the same merchant with money coming in, and may deserve a
  // different category from the purchase.
  test("keeps money in and money out apart", () => {
    const groups = groupMerchants([
      row("a", "TESCO STORES 3421", -10),
      row("b", "TESCO STORES 2211", 10),
    ]);

    expect(groups.map((g) => g.direction).sort()).toEqual(["in", "out"]);
  });

  test("leaves out person-to-person payments and descriptions with no letters", () => {
    const groups = groupMerchants([
      row("a", "FASTER PAYMENT TO J SMITH"),
      row("b", "12345"),
      row("c", "GREGGS 1"),
    ]);

    expect(groups.map((g) => g.merchant)).toEqual(["greggs"]);
  });

  test("puts the merchants covering most rows first, so the cap keeps them", () => {
    const groups = groupMerchants([
      row("a", "ALDI"),
      row("b", "GREGGS 1"),
      row("c", "GREGGS 2"),
    ]);

    expect(groups.map((g) => g.merchant)).toEqual(["greggs", "aldi"]);
  });
});

describe("buildPrompt", () => {
  const groups = groupMerchants([
    row("tx-1", "GREGGS 1234 LONDON"),
    row("tx-2", "ACME PAYROLL 2026", 2000),
  ]);
  const prompt = buildPrompt(groups, categories);
  const payload = JSON.parse(prompt.user);

  // The ADR lists exactly what leaves the app. A new field here would be a
  // privacy change shipped by accident.
  test("sends only an id, the merchant and the direction for each merchant", () => {
    for (const merchant of payload.merchants) {
      expect(Object.keys(merchant)).toEqual(["id", "merchant", "direction"]);
    }
  });

  test("sends only a ref, name, kind and section for each category", () => {
    for (const category of payload.categories) {
      expect(Object.keys(category)).toEqual(["ref", "name", "kind", "section"]);
    }
  });

  test("sends no digits, no transaction ids and no category ids", () => {
    const sent = prompt.system + prompt.user;
    expect(
      payload.merchants.map((m: { merchant: string }) => m.merchant),
    ).toEqual(["acme payroll", "greggs london"]);
    for (const merchant of payload.merchants) {
      expect(merchant.merchant).not.toMatch(/\d/);
    }
    for (const id of ["tx-1", "tx-2", "id-salary", "id-food", "id-shop"]) {
      expect(sent).not.toContain(id);
    }
  });

  test("maps each short ref back to its category", () => {
    expect([...prompt.refs.values()].sort()).toEqual(
      ["id-food", "id-salary", "id-shop"].sort(),
    );
  });

  test("caps the request", () => {
    expect(MAX_AI_MERCHANTS_PER_CALL).toBe(100);
  });
});

describe("readAnswer", () => {
  const groups = groupMerchants([
    row("tx-out", "GREGGS 1"),
    row("tx-in", "TESCO REFUND", 4),
  ]);
  const { refs } = buildPrompt(groups, categories);
  const refOf = (id: string) =>
    [...refs.entries()].find(([, categoryId]) => categoryId === id)?.[0] ?? "";
  const idOf = (merchant: string) =>
    String(groups.findIndex((g) => g.merchant === merchant) + 1);
  const answer = (suggestions: { id: string; ref: string | null }[]) =>
    answerSchema.parse({ suggestions });

  test("applies a fitting category to every row of the merchant", () => {
    const result = readAnswer(
      answer([{ id: `m${idOf("greggs")}`, ref: refOf("id-food") }]),
      groups,
      refs,
      categories,
    );

    expect(result).toEqual([
      { transactionIds: ["tx-out"], categoryId: "id-food" },
    ]);
  });

  test("drops a ref it never sent, a merchant it never asked about, and null", () => {
    const result = readAnswer(
      answer([
        { id: `m${idOf("greggs")}`, ref: "c99" },
        { id: "m42", ref: refOf("id-food") },
        { id: `m${idOf("tesco refund")}`, ref: null },
      ]),
      groups,
      refs,
      categories,
    );

    expect(result).toEqual([]);
  });

  test("drops an income category on money going out", () => {
    const result = readAnswer(
      answer([{ id: `m${idOf("greggs")}`, ref: refOf("id-salary") }]),
      groups,
      refs,
      categories,
    );

    expect(result).toEqual([]);
  });

  test("keeps an expense category on money coming in, since refunds are common", () => {
    const result = readAnswer(
      answer([{ id: `m${idOf("tesco refund")}`, ref: refOf("id-shop") }]),
      groups,
      refs,
      categories,
    );

    expect(result).toEqual([
      { transactionIds: ["tx-in"], categoryId: "id-shop" },
    ]);
  });

  test("uses the first answer when a merchant is answered twice", () => {
    const id = `m${idOf("greggs")}`;
    const result = readAnswer(
      answer([
        { id, ref: refOf("id-food") },
        { id, ref: refOf("id-shop") },
      ]),
      groups,
      refs,
      categories,
    );

    expect(result).toEqual([
      { transactionIds: ["tx-out"], categoryId: "id-food" },
    ]);
  });
});
