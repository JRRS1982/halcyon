import {
  type BalancePrompt,
  balanceStepCopy,
  editableBalance,
  newestMonth,
  readBalance,
} from "@/lib/transactions/balancePrompt";

const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

// The month the step after an import asks about. If this is wrong, a user
// files their balance under a month the statement did not run to.
describe("newestMonth", () => {
  test("is the month of the newest date, whatever order they come in", () => {
    expect(
      newestMonth([day("2026-10-28"), day("2026-11-03"), day("2026-11-01")]),
    ).toEqual({ year: 2026, month: 10 });
  });

  test("follows the newest date across a year end", () => {
    expect(newestMonth([day("2027-01-01"), day("2026-12-31")])).toEqual({
      year: 2027,
      month: 0,
    });
  });

  test("keeps the last day of a month in that month", () => {
    expect(newestMonth([day("2026-11-30")])).toEqual({ year: 2026, month: 10 });
  });

  test("is nothing when no row was imported", () => {
    expect(newestMonth([])).toBeNull();
  });
});

const november: BalancePrompt = {
  accountId: "acc",
  kind: "ASSET",
  year: 2026,
  month: 10,
  existing: null,
};

const copy = (
  prompt: BalancePrompt,
  today: string,
  accountName = "Current Account",
) =>
  balanceStepCopy({
    prompt,
    accountName,
    today: day(today),
    currency: "GBP",
    numberFormat: "COMMA_2",
  });

// What the step says. If this is wrong, a user is told to use the wrong day's
// figure, or replaces a recorded balance without being told it was there.
describe("balanceStepCopy", () => {
  test("names the month and the account", () => {
    expect(copy(november, "2026-12-17")).toMatchObject({
      title: "Update the November 2026 balance for Current Account",
      label: "Balance",
      existing: null,
      saved: "November 2026 balance saved for Current Account.",
    });
  });

  test("a finished month asks for the balance on its last day", () => {
    expect(copy(november, "2026-12-17").hint).toBe(
      "Use the balance on 30 November. The last day of every month keeps your months comparable.",
    );
  });

  test("an unfinished month takes today's balance for now", () => {
    expect(copy(november, "2026-11-17").hint).toBe(
      "Today's balance is fine for now. Update it on 30 November: the last day of every month keeps your months comparable.",
    );
  });

  // On the last day, today's balance is the month-end one, so there is
  // nothing to come back and update.
  test("the last day itself asks for that day's balance", () => {
    expect(copy(november, "2026-11-30").hint).toMatch(
      /^Use the balance on 30 November\./,
    );
    expect(copy(november, "2026-11-29").hint).toMatch(/^Today's balance/);
  });

  test("knows how long each month is, leap years included", () => {
    expect(copy({ ...november, month: 11 }, "2027-01-05").hint).toContain(
      "31 December",
    );
    expect(
      copy({ ...november, year: 2028, month: 1 }, "2028-03-05").hint,
    ).toContain("29 February");
  });

  test("a liability is asked for what is owed", () => {
    const card: BalancePrompt = { ...november, kind: "LIABILITY" };

    expect(copy(card, "2026-12-17", "Barclaycard")).toMatchObject({
      title: "Update what you owe on Barclaycard for November 2026",
      label: "Amount owed",
      hint: "Use what you owed on 30 November. The last day of every month keeps your months comparable.",
    });
    expect(copy(card, "2026-11-17", "Barclaycard").hint).toBe(
      "What you owe today is fine for now. Update it on 30 November: the last day of every month keeps your months comparable.",
    );
  });

  test("a value the month already holds is said, so it is replaced knowingly", () => {
    const held = { value: 1250, isCarriedOver: false };

    expect(copy({ ...november, existing: held }, "2026-12-17").existing).toBe(
      "November 2026 already has £1,250.00 recorded. Saving replaces it.",
    );
  });

  test("a carried-over value reads as copied, not confirmed", () => {
    const held = { value: 1250, isCarriedOver: true };

    expect(copy({ ...november, existing: held }, "2026-12-17").existing).toBe(
      "£1,250.00 was copied from an earlier month and is not confirmed for November 2026. Save to confirm it, or type the new figure.",
    );
  });
});

const read = (typed: string) => readBalance(typed, "ASSET", "GBP", "COMMA_2");

// What the field accepts. If this is wrong, "1,250" is saved as 1, or half of
// an unclear entry becomes the month's balance.
describe("readBalance", () => {
  test.each([
    ["1,250", 1250],
    ["£1,250.00", 1250],
    ["1250.5", 1250.5],
    ["  £ 1,234,567.89 ", 1234567.89],
    ["0", 0],
    ["0.07", 0.07],
    ["-120.50", -120.5],
    ["−£120.50", -120.5],
  ])("reads %j as %d", (typed, value) => {
    expect(read(typed)).toEqual({ ok: true, value });
  });

  test.each([
    "1,25",
    "1.250",
    "12,50,00",
    "1,250 approx",
    "12 or so",
    "1.2.3",
    "1e3",
    "+5",
    "£",
    "$1,250",
    "abc",
  ])("refuses %j rather than save part of it", (typed) => {
    expect(read(typed)).toEqual({
      ok: false,
      reason: "That is not a clear amount. Type it like 1,250.50.",
    });
  });

  test("an empty field asks for the figure, in the account's own words", () => {
    expect(read("  ")).toEqual({
      ok: false,
      reason: "Enter the balance, or choose Not now.",
    });
    expect(readBalance("", "LIABILITY", "GBP")).toEqual({
      ok: false,
      reason: "Enter what you owe, or choose Not now.",
    });
  });

  test("a number the database cannot hold is refused", () => {
    expect(read("9999999999999")).toEqual({
      ok: false,
      reason: "That number is too large to save.",
    });
  });

  test("reads the user's own number format, and only that one", () => {
    expect(readBalance("1.250,50", "ASSET", "EUR", "DOT_2")).toEqual({
      ok: true,
      value: 1250.5,
    });
    expect(readBalance("€1 250,50", "ASSET", "EUR", "SPACE_2")).toEqual({
      ok: true,
      value: 1250.5,
    });
    expect(readBalance("1,250.50", "ASSET", "EUR", "DOT_2")).toEqual({
      ok: false,
      reason: "That is not a clear amount. Type it like 1.250,50.",
    });
  });

  test("takes no symbol when the user shows none", () => {
    expect(readBalance("1250", "ASSET", "NONE")).toEqual({
      ok: true,
      value: 1250,
    });
    expect(readBalance("£1250", "ASSET", "NONE").ok).toBe(false);
  });
});

// The value already recorded, as the field shows it. If this is wrong, saving
// without touching the field changes the balance.
describe("editableBalance", () => {
  test.each([
    [1250, "1,250"],
    [1250.5, "1,250.50"],
    [0.07, "0.07"],
    [0, "0"],
    [-120.5, "-120.50"],
  ])("shows %d as %j", (value, text) => {
    expect(editableBalance(value, "COMMA_2")).toBe(text);
  });

  test("keeps the pence when the user's format shows none", () => {
    expect(editableBalance(1250.55, "COMMA_0")).toBe("1,250.55");
  });

  test.each(["COMMA_0", "DOT_2", "SPACE_2"] as const)(
    "reads back to the same number in %s",
    (numberFormat) => {
      for (const value of [0, 0.07, 1250, 1250.5, 1234567.89, -120.5]) {
        expect(
          readBalance(
            editableBalance(value, numberFormat),
            "ASSET",
            "GBP",
            numberFormat,
          ),
        ).toEqual({ ok: true, value });
      }
    },
  );
});
