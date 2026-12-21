// src/app/(app)/balance/BalanceSheet.test.tsx
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { ThemeProvider } from "styled-components";
import {
  BalanceSheet,
  type SerializedAccountRow,
  type SerializedPeriod,
} from "@/app/(app)/balance/BalanceSheet";
import { accountTypesOfKind } from "@/lib/accounts/accountDraft";
import { formatAmount } from "@/lib/settings/currency";
import { theme } from "@/lib/theme";

const refresh = jest.fn();
jest.mock("next/navigation", () => ({
  useRouter: () => ({ push: jest.fn(), refresh }),
}));

const upsertBalanceValue = jest.fn();
const clearBalanceValue = jest.fn();
jest.mock("@/app/(app)/balance/actions", () => ({
  clearBalanceValue: (...args: unknown[]) => clearBalanceValue(...args),
  copyBalancePeriodFrom: jest.fn(),
  listCopyableBalancePeriods: jest.fn().mockResolvedValue([]),
  upsertBalanceValue: (...args: unknown[]) => upsertBalanceValue(...args),
}));

const accountDeletionCounts = jest.fn();
const setAccountType = jest.fn();
const setAccountSection = jest.fn();
const renameAccount = jest.fn();
const setAccountTerms = jest.fn();
jest.mock("@/app/(app)/balance/accountActions", () => ({
  accountDeletionCounts: (...args: unknown[]) => accountDeletionCounts(...args),
  createAccount: jest.fn(),
  // renameAccount/setAccountSection/setAccountType/setAccountTerms are called
  // from AccountCard now, not BalanceSheet directly — it opens the card
  // rather than editing these in place. Mocked here all the same, since
  // AccountCard imports from this same module path.
  renameAccount: (...args: unknown[]) => renameAccount(...args),
  setAccountSection: (...args: unknown[]) => setAccountSection(...args),
  setAccountType: (...args: unknown[]) => setAccountType(...args),
  setAccountTerms: (...args: unknown[]) => setAccountTerms(...args),
}));

const period: SerializedPeriod = {
  id: "11111111-1111-1111-1111-111111111111",
  label: "March 2026",
  startDate: "2026-03-01T00:00:00.000Z",
  endDate: "2026-03-31T00:00:00.000Z",
};

const baseRow: SerializedAccountRow = {
  accountId: "22222222-2222-2222-2222-222222222222",
  name: "Current account",
  type: "CURRENT_ACCOUNT",
  kind: "ASSET",
  section: "CURRENT",
  sortOrder: 1,
  terms: {},
  value: 100,
  notes: null,
  carriedOver: false,
};

const renderSheet = (rows: SerializedAccountRow[]) =>
  render(
    <ThemeProvider theme={theme}>
      <BalanceSheet
        period={period}
        initialRows={rows}
        year={2026}
        month={2}
        currency="GBP"
        numberFormat="COMMA_0"
      />
    </ThemeProvider>,
  );

describe("BalanceSheet — refresh adoption vs. an unsaved edit", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    // Never resolves within this test — the debounce that would call it is
    // never allowed to fire (fake timers, never advanced).
    upsertBalanceValue.mockReset();
    upsertBalanceValue.mockImplementation(() => new Promise(() => {}));
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  // The bug this pins: editField applies the optimistic edit and schedules
  // a 500ms-debounced write; pendingSavesRef only increments once that
  // timer fires. A router.refresh() landing during the debounce window
  // (simulated here as a rerender with the server's still-stale
  // initialRows) must not let the "adopt fresh server data" effect
  // clobber the edit that's still waiting to be sent.
  test("an edit mid-debounce survives a refresh that lands with stale props", () => {
    const { rerender } = renderSheet([baseRow]);

    const amountInput = screen.getByPlaceholderText("0") as HTMLInputElement;
    fireEvent.focus(amountInput);
    fireEvent.change(amountInput, { target: { value: "200" } });
    fireEvent.blur(amountInput);

    // Debounce timer is still pending — jest.useFakeTimers() means it
    // genuinely has not fired. A refresh lands anyway, with the server's
    // pre-write snapshot (value still 100).
    rerender(
      <ThemeProvider theme={theme}>
        <BalanceSheet
          period={period}
          initialRows={[{ ...baseRow, value: 100 }]}
          year={2026}
          month={2}
          currency="GBP"
          numberFormat="COMMA_0"
        />
      </ThemeProvider>,
    );

    expect(amountInput.value).toBe(formatAmount("GBP", 200, "COMMA_0"));
  });
});

describe("BalanceSheet — dirty tracking is per item, not one shared flag", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    upsertBalanceValue.mockReset();
    upsertBalanceValue.mockResolvedValue(undefined);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  // The bug this pins: a single boolean "something is dirty" flag is cleared
  // unconditionally the instant *any* item's debounced save starts — even
  // while a second item, edited moments later, is still sitting in its own
  // (separately keyed) debounce timer. Once that happens, a refresh landing
  // before the second item's timer fires sees "dirty: false, nothing
  // pending" and silently overwrites the second item's still-unsaved
  // optimistic value with the server's stale snapshot.
  test("editing a second cell shortly after the first survives a refresh landing once the first save completes", async () => {
    const rowA: SerializedAccountRow = {
      ...baseRow,
      accountId: "account-a",
      name: "Current account",
      value: 100,
      sortOrder: 1,
    };
    const rowB: SerializedAccountRow = {
      ...baseRow,
      accountId: "account-b",
      name: "Savings",
      value: 50,
      sortOrder: 2,
    };
    const { rerender } = renderSheet([rowA, rowB]);

    const amountInputs = screen.getAllByPlaceholderText(
      "0",
    ) as HTMLInputElement[];
    const inputA = amountInputs[0];
    const inputB = amountInputs[1];
    if (!inputA || !inputB) throw new Error("expected two amount inputs");

    // Edit A.
    fireEvent.focus(inputA);
    fireEvent.change(inputA, { target: { value: "200" } });
    fireEvent.blur(inputA);

    // 100ms later — still inside A's 500ms debounce window — edit B too.
    await act(async () => {
      await jest.advanceTimersByTimeAsync(100);
    });
    fireEvent.focus(inputB);
    fireEvent.change(inputB, { target: { value: "999" } });
    fireEvent.blur(inputB);

    // Advance to A's 500ms mark (started at t=0): A's debounced save fires
    // and completes. B's own timer (started at t=100) has 100ms left — it
    // has not fired, so B's edit is still only optimistic.
    await act(async () => {
      await jest.advanceTimersByTimeAsync(400);
    });
    expect(upsertBalanceValue).toHaveBeenCalledTimes(1);
    expect(upsertBalanceValue).toHaveBeenCalledWith({
      accountId: "account-a",
      year: 2026,
      month: 2,
      value: 200,
    });

    // A refresh lands right now — e.g. router.refresh() from an unrelated
    // action — carrying the server's pre-edit snapshot for both rows.
    rerender(
      <ThemeProvider theme={theme}>
        <BalanceSheet
          period={period}
          initialRows={[rowA, rowB]}
          year={2026}
          month={2}
          currency="GBP"
          numberFormat="COMMA_0"
        />
      </ThemeProvider>,
    );

    // Both edits must still be showing — B's save hasn't landed yet, and
    // wiping A's display would disagree with what was just successfully
    // saved for it.
    expect(inputA.value).toBe(formatAmount("GBP", 200, "COMMA_0"));
    expect(inputB.value).toBe(formatAmount("GBP", 999, "COMMA_0"));
  });
});

describe("BalanceSheet — an account with no value this month", () => {
  // The whole point of listing accounts rather than rows: an account the
  // user hasn't got to yet still has a line, with an empty cell to type
  // into. A zero would be a number they never gave.
  test("renders an empty cell and says how many accounts are waiting", () => {
    renderSheet([{ ...baseRow, value: null }]);

    const amountInput = screen.getByPlaceholderText("0") as HTMLInputElement;
    expect(amountInput.value).toBe("");
    expect(screen.getByText("1 account without a value")).toBeInTheDocument();
  });

  // A note describes this month's figure. With no figure there is no row to
  // hang it on, and saving one would invent a £0 the user never typed — so
  // the notes cell waits rather than letting them type into a dead end.
  test("the notes cell waits for a value", () => {
    upsertBalanceValue.mockReset();
    renderSheet([{ ...baseRow, value: null }]);

    const notes = screen.getByPlaceholderText(
      "Enter a value first",
    ) as HTMLInputElement;
    expect(notes).toBeDisabled();

    fireEvent.change(notes, { target: { value: "Chase the statement" } });
    expect(upsertBalanceValue).not.toHaveBeenCalled();
  });

  test("the notes cell opens up once the row has a value", () => {
    renderSheet([baseRow]);

    expect(screen.getByPlaceholderText("Notes (optional)")).toBeEnabled();
  });

  test("counts every account still without one", () => {
    renderSheet([
      { ...baseRow, value: null },
      { ...baseRow, accountId: "account-b", name: "Savings", value: null },
      { ...baseRow, accountId: "account-c", name: "ISA", value: 12 },
    ]);

    expect(screen.getByText("2 accounts without a value")).toBeInTheDocument();
  });
});

describe("BalanceSheet — the row's card owns type and section now", () => {
  beforeEach(() => {
    setAccountType.mockReset();
    setAccountType.mockResolvedValue(undefined);
  });

  // The toolbar's row-scoped "Change type" select is gone — clicking the
  // row's name is the only way to reach it, and it opens AccountCard.
  const openCard = () =>
    fireEvent.click(screen.getByRole("button", { name: baseRow.name }));

  // Same kind only: an account never crosses between assets and liabilities
  // (setAccountType refuses it), so the list is the nine asset types and
  // nothing else.
  test("an asset row's card offers exactly the nine asset types", () => {
    renderSheet([baseRow]);
    openCard();

    const select = screen.getByLabelText("Type") as HTMLSelectElement;
    expect([...select.options].map((o) => o.textContent)).toEqual(
      accountTypesOfKind("ASSET").map((t) => t.label),
    );
    expect(select.options).toHaveLength(9);
  });

  test("picking a type in the card saves it against the account", async () => {
    renderSheet([baseRow]);
    openCard();

    fireEvent.change(screen.getByLabelText("Type"), {
      target: { value: "SAVINGS" },
    });

    await waitFor(() =>
      expect(setAccountType).toHaveBeenCalledWith({
        accountId: baseRow.accountId,
        type: "SAVINGS",
      }),
    );
  });

  // A refusal names the blocker — a linked mortgage, a plan sale event — and
  // that sentence is the only thing telling the user what to deal with
  // first, so the card shows it as written rather than as "Save failed".
  test("a refusal is shown in the card, verbatim", async () => {
    setAccountType.mockRejectedValue(
      new Error("Home is linked to its mortgage/property — unlink first"),
    );
    renderSheet([baseRow]);
    openCard();

    fireEvent.change(screen.getByLabelText("Type"), {
      target: { value: "SAVINGS" },
    });

    expect(
      await screen.findByText(
        "Home is linked to its mortgage/property — unlink first",
      ),
    ).toBeInTheDocument();
  });
});

describe("BalanceSheet — a background save error is not swallowed by the card", () => {
  beforeEach(() => {
    upsertBalanceValue.mockReset();
    upsertBalanceValue.mockRejectedValue(
      new Error("Could not save this value"),
    );
    renameAccount.mockReset();
    renameAccount.mockResolvedValue(undefined);
  });

  // The regression this pins: a row's value/notes save can fail in the
  // background while the card happens to be open for a different reason.
  // AccountCard shows its own errors inline and never reports them to the
  // sheet (that used to be the whole problem — see below), so a *successful*
  // write inside the card must not touch the sheet's own `saveError` at all.
  // Before the fix, opening the card suppressed this banner outright (to
  // avoid literally duplicating AccountCard's own error text, which the
  // card no longer reports upward), and onSaved's unconditional
  // setSaveError(null) then erased the message the instant any card field
  // saved successfully — so the specific server sentence was never seen,
  // only a generic "Failed — retry" pip flash that a later "Saved" could
  // overwrite before anyone noticed.
  test("a value save that fails stays visible after a successful edit inside the open card", async () => {
    renderSheet([baseRow]);

    const amountInput = screen.getByPlaceholderText("0") as HTMLInputElement;
    fireEvent.focus(amountInput);
    fireEvent.change(amountInput, { target: { value: "200" } });
    fireEvent.blur(amountInput);

    // Real timers: outlasts the 500ms debounce for the failed background save.
    expect(
      await screen.findByText(
        "Could not save this value",
        {},
        { timeout: 2_000 },
      ),
    ).toBeInTheDocument();

    // Open the card (unrelated to the failed save above) and successfully
    // commit a field inside it.
    fireEvent.click(screen.getByRole("button", { name: baseRow.name }));
    const nameField = screen.getByLabelText("Name");
    fireEvent.change(nameField, { target: { value: "Renamed account" } });
    fireEvent.blur(nameField);

    await waitFor(() => expect(renameAccount).toHaveBeenCalled());

    // The background error is still exactly where it was — a successful
    // card write carries no information about it either way.
    expect(screen.getByText("Could not save this value")).toBeInTheDocument();
  });
});

describe("BalanceSheet — deleting a row", () => {
  beforeEach(() => {
    accountDeletionCounts.mockClear();
  });

  // Every row is an account now, so the delete gesture always goes through
  // the counts-then-confirm panel — the one hard delete in the app never
  // happens without the size of what it removes stated up front.
  test("opens the delete panel with the account's counts", async () => {
    accountDeletionCounts.mockResolvedValue({
      months: 3,
      budgetRows: 1,
      transactions: 0,
      importBatches: 0,
      linked: null,
    });
    renderSheet([baseRow]);

    // Focusing any cell in the row engages the row-scoped delete control —
    // the amount cell, here, so the row is focused without opening the card.
    fireEvent.focus(screen.getByPlaceholderText("0"));
    fireEvent.click(screen.getByRole("button", { name: /delete row/i }));

    expect(await screen.findByRole("alertdialog")).toBeInTheDocument();
    expect(accountDeletionCounts).toHaveBeenCalledWith({
      accountId: baseRow.accountId,
    });
  });
});

describe("BalanceSheet — a value and a note typed in the same breath", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    upsertBalanceValue.mockReset();
    upsertBalanceValue.mockResolvedValue(undefined);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  // The bug this pins: value and notes share the debounce key
  // `${accountId}:value`, and the debounce keeps only the latest call's
  // arguments. Typing a value and then a note inside one 500ms window used to
  // send the note alone — on an unobserved month the server then refuses with
  // "Enter a value first", and on an observed one the value is lost in
  // silence. Both fields must travel in the single call that fires.
  test("sends one save carrying both fields", async () => {
    renderSheet([{ ...baseRow, value: null, notes: null }]);

    const amountInput = screen.getByPlaceholderText("0") as HTMLInputElement;
    fireEvent.focus(amountInput);
    fireEvent.change(amountInput, { target: { value: "200" } });
    fireEvent.blur(amountInput);

    // The optimistic value opens the notes cell; the note is typed 100ms in,
    // well inside the value's still-pending 500ms window.
    await act(async () => {
      await jest.advanceTimersByTimeAsync(100);
    });
    const notes = screen.getByPlaceholderText(
      "Notes (optional)",
    ) as HTMLInputElement;
    fireEvent.change(notes, { target: { value: "Statement pending" } });

    await act(async () => {
      await jest.advanceTimersByTimeAsync(600);
    });

    expect(upsertBalanceValue).toHaveBeenCalledTimes(1);
    expect(upsertBalanceValue).toHaveBeenCalledWith({
      accountId: baseRow.accountId,
      year: 2026,
      month: 2,
      value: 200,
      notes: "Statement pending",
    });
  });
});

describe("BalanceSheet — a value typed just before leaving the month", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    upsertBalanceValue.mockReset();
    upsertBalanceValue.mockResolvedValue(undefined);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  // The page keys the sheet on its month, so changing month swaps one sheet
  // for another. Inside the delay that used to cancel the save. It must be
  // sent, and to the month the value was typed in, not the one arrived at.
  test("is saved to the month it was typed in", async () => {
    const sheetFor = (month: number) => (
      <ThemeProvider theme={theme}>
        <BalanceSheet
          key={month}
          period={period}
          initialRows={[baseRow]}
          year={2026}
          month={month}
          currency="GBP"
          numberFormat="COMMA_0"
        />
      </ThemeProvider>
    );
    const { rerender } = render(sheetFor(2));

    const amountInput = screen.getByPlaceholderText("0");
    fireEvent.focus(amountInput);
    fireEvent.change(amountInput, { target: { value: "200" } });
    await act(async () => {
      rerender(sheetFor(3));
    });

    expect(upsertBalanceValue).toHaveBeenCalledTimes(1);
    expect(upsertBalanceValue).toHaveBeenCalledWith({
      accountId: baseRow.accountId,
      year: 2026,
      month: 2,
      value: 200,
    });
  });
});

describe("BalanceSheet — typing an amount", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    upsertBalanceValue.mockReset();
    upsertBalanceValue.mockResolvedValue(undefined);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  const typeAmount = async (
    typed: string,
    numberFormat: "COMMA_0" | "DOT_2" = "COMMA_0",
  ) => {
    render(
      <ThemeProvider theme={theme}>
        <BalanceSheet
          period={period}
          initialRows={[baseRow]}
          year={2026}
          month={2}
          currency="GBP"
          numberFormat={numberFormat}
        />
      </ThemeProvider>,
    );
    const amountInput = screen.getByPlaceholderText(/^0/) as HTMLInputElement;
    fireEvent.focus(amountInput);
    fireEvent.change(amountInput, { target: { value: typed } });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(600);
    });
    return amountInput;
  };

  const savedValue = () => upsertBalanceValue.mock.calls.at(-1)?.[0].value;

  // The bug this pins: the cell read its text with parseFloat, which stops at
  // the first character it does not know. 1,250 was saved as 1.
  test("reads a thousands separator the way the budget sheet does", async () => {
    await typeAmount("1,250");

    expect(savedValue()).toBe(1250);
  });

  test("reads the user's own number format", async () => {
    await typeAmount("1.250,50", "DOT_2");

    expect(savedValue()).toBe(1250.5);
  });

  // What is saved is what the cell shows: anything that is not part of a
  // number goes as it is typed, rather than being left on screen and ignored.
  test("shows exactly what it saves", async () => {
    const amountInput = await typeAmount("12x50");

    expect(amountInput.value).toBe("1,250");
    expect(savedValue()).toBe(1250);
  });

  // The cell shows whole pounds in this format, but the pence are stored.
  // Looking at a value must not round it.
  test("leaves a value alone when the cell is only visited", async () => {
    render(
      <ThemeProvider theme={theme}>
        <BalanceSheet
          period={period}
          initialRows={[{ ...baseRow, value: 1250.37 }]}
          year={2026}
          month={2}
          currency="GBP"
          numberFormat="COMMA_0"
        />
      </ThemeProvider>,
    );
    const amountInput = screen.getByPlaceholderText("0") as HTMLInputElement;
    fireEvent.focus(amountInput);
    expect(amountInput.value).toBe("1,250.37");
    fireEvent.blur(amountInput);
    await act(async () => {
      await jest.advanceTimersByTimeAsync(600);
    });

    expect(upsertBalanceValue).not.toHaveBeenCalled();
  });
});
