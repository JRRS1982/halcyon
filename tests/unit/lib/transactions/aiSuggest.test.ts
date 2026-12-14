import {
  answerSchema,
  batchMerchants,
  buildPrompt,
  FIRST_BATCH_MERCHANTS,
  groupMerchants,
  looksLikePersonalPayment,
  MAX_AI_MERCHANTS_PER_CALL,
  type MerchantGroup,
  readAnswer,
} from "@/lib/transactions/aiSuggest";
import type { LedgerCategory } from "@/lib/transactions/categories";

const categories: LedgerCategory[] = [
  { id: "id-salary", label: "Salary", type: "INCOME", section: "Salary" },
  { id: "id-food", label: "Eating out", type: "EXPENSE", section: "Variable" },
  { id: "id-shop", label: "Groceries", type: "EXPENSE", section: "Variable" },
];

const row = (
  id: string,
  description: string,
  amount = -5,
  date = "2026-12-01",
) => ({
  id,
  date: new Date(`${date}T00:00:00.000Z`),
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
      expect.objectContaining({
        merchant: "tesco stores",
        direction: "out",
        transactionIds: ["a", "b"],
      }),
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

  // The newest rows are the ones on screen, so they must fill in first.
  test("puts the most recently seen merchants first", () => {
    const groups = groupMerchants([
      row("a", "ALDI", -5, "2026-11-01"),
      row("b", "ALDI", -5, "2026-11-02"),
      row("c", "GREGGS 1", -5, "2026-12-01"),
    ]);

    expect(groups.map((g) => g.merchant)).toEqual(["greggs", "aldi"]);
  });

  test("among merchants last seen the same day, puts the one covering most rows first", () => {
    const groups = groupMerchants([
      row("a", "ALDI"),
      row("b", "GREGGS 1"),
      row("c", "GREGGS 2"),
    ]);

    expect(groups.map((g) => g.merchant)).toEqual(["greggs", "aldi"]);
  });
});

describe("batchMerchants", () => {
  const groups = (n: number): MerchantGroup[] =>
    Array.from({ length: n }, (_, i) => ({
      merchant: `m${i}`,
      direction: "out",
      transactionIds: [`t${i}`],
      latest: new Date(0),
    }));

  // A small first batch is what makes the top of the page fill in quickly.
  test("sends a small first batch, then full ones, keeping the order", () => {
    const batches = batchMerchants(groups(250));

    expect(batches.map((b) => b.length)).toEqual([
      FIRST_BATCH_MERCHANTS,
      MAX_AI_MERCHANTS_PER_CALL,
      MAX_AI_MERCHANTS_PER_CALL,
      250 - FIRST_BATCH_MERCHANTS - 2 * MAX_AI_MERCHANTS_PER_CALL,
    ]);
    expect(batches.flat().map((g) => g.merchant)).toEqual(
      groups(250).map((g) => g.merchant),
    );
  });

  test("sends nothing for no merchants", () => {
    expect(batchMerchants([])).toEqual([]);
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
    groups.findIndex((g) => g.merchant === merchant) + 1;
  const answer = (picks: { ref: string; merchants: number[] }[]) =>
    answerSchema.parse({ picks });
  const read = (picks: { ref: string; merchants: number[] }[]) =>
    readAnswer(answer(picks), groups, refs, categories);

  test("applies a fitting category to every row of the merchant", () => {
    expect(
      read([{ ref: refOf("id-food"), merchants: [idOf("greggs")] }]).picks,
    ).toEqual([{ transactionIds: ["tx-out"], categoryId: "id-food" }]);
  });

  // No fit is remembered, so a merchant left out must be reported as such.
  test("reports every merchant it left out as no fit", () => {
    const { noFit } = read([
      { ref: refOf("id-food"), merchants: [idOf("greggs")] },
    ]);

    expect(noFit.map((g) => g.merchant)).toEqual(["tesco refund"]);
  });

  test("drops a ref it never sent and a merchant it never asked about", () => {
    const { picks, noFit } = read([
      { ref: "c99", merchants: [idOf("greggs")] },
      { ref: refOf("id-food"), merchants: [42] },
    ]);

    expect(picks).toEqual([]);
    expect(noFit).toHaveLength(2);
  });

  test("drops an income category on money going out", () => {
    expect(
      read([{ ref: refOf("id-salary"), merchants: [idOf("greggs")] }]).picks,
    ).toEqual([]);
  });

  test("keeps an expense category on money coming in, since refunds are common", () => {
    expect(
      read([{ ref: refOf("id-shop"), merchants: [idOf("tesco refund")] }])
        .picks,
    ).toEqual([{ transactionIds: ["tx-in"], categoryId: "id-shop" }]);
  });

  test("uses the first answer when a merchant is answered twice", () => {
    expect(
      read([
        { ref: refOf("id-food"), merchants: [idOf("greggs")] },
        { ref: refOf("id-shop"), merchants: [idOf("greggs")] },
      ]).picks,
    ).toEqual([{ transactionIds: ["tx-out"], categoryId: "id-food" }]);
  });
});
