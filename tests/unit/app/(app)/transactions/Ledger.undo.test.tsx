// The Undo after a category change: every change in the ledger says what it
// did in the corner, with an Undo (and Ctrl/Cmd+Z) that puts the rows back,
// and the changed rows stay on screen until the view changes. If this breaks,
// a user loses track of a row that vanished under "Uncategorised only", or
// cannot take back a mis-click.

import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { ThemeProvider } from "styled-components";
import { restoreRows } from "@/app/(app)/transactions/actions";
import { Ledger } from "@/app/(app)/transactions/Ledger";
import { theme } from "@/lib/theme";
import { parseLedgerSearchParams } from "@/lib/transactions/pagination";
import type { LedgerPage, LedgerTransaction } from "@/lib/transactions/server";

const NO_QUICK_COUNTS = {
  uncategorized: 0,
  toCheck: 0,
  possibleTransfers: null,
};

jest.mock("next/navigation", () => ({
  useRouter: () => ({
    push: jest.fn(),
    refresh: jest.fn(),
    replace: jest.fn(),
  }),
  useSearchParams: () => new URLSearchParams(),
}));

jest.mock("@/app/(app)/transactions/actions", () => ({
  bulkDeleteTransactions: jest.fn(),
  bulkSetTransactionCategory: jest.fn(),
  bulkSetTransactionTransfer: jest.fn(),
  createAccountAndTransfer: jest.fn(),
  createAndAssignCategory: jest.fn(),
  restoreRows: jest.fn(async ({ rows }: { rows: { id: string }[] }) => ({
    restored: rows.map((row) => row.id),
    skipped: [],
  })),
  setTransactionCategory: jest.fn(),
  setTransactionNote: jest.fn(),
  setTransactionTransfer: jest.fn(),
}));

const ACCOUNT = "22222222-2222-2222-2222-222222222222";
const FOOD = "33333333-3333-3333-3333-333333333333";
const EATING = "44444444-4444-4444-4444-444444444444";

const row = (
  id: string,
  description: string,
  extra: Partial<LedgerTransaction> = {},
): LedgerTransaction => ({
  id,
  date: "2026-11-28",
  amount: -12.5,
  description,
  categoryId: null,
  transferAccountId: null,
  isCategoryConfirmed: true,
  isCategorySuggestedByAi: false,
  accountId: ACCOUNT,
  accountName: "Current",
  note: null,
  extra: null,
  ...extra,
});

const GREGGS = row("tx1", "Greggs", {
  categoryId: EATING,
  isCategoryConfirmed: false,
  isCategorySuggestedByAi: false,
});
const TESCO = row("tx2", "Tesco");

const pageOf = (items: LedgerTransaction[]): LedgerPage => ({
  items,
  total: items.length,
  pairs: null,
});

const ledger = (page: LedgerPage, params: Record<string, string> = {}) => (
  <ThemeProvider theme={theme}>
    <Ledger
      quickFilterCounts={NO_QUICK_COUNTS}
      page={page}
      query={parseLedgerSearchParams(params)}
      categories={[
        { id: FOOD, label: "Food", type: "EXPENSE", section: "Variable" },
        {
          id: EATING,
          label: "Eating out",
          type: "EXPENSE",
          section: "Discretionary",
        },
      ]}
      transferAccounts={[{ id: ACCOUNT, name: "Current", kind: "ASSET" }]}
      transfersEnabled={true}
    />
  </ThemeProvider>
);

const renderLedger = (params: Record<string, string> = {}) =>
  render(ledger(pageOf([GREGGS, TESCO]), params));

const rowOf = (description: string) =>
  screen.getByRole("row", { name: new RegExp(description) });

// Picks Food from the category box on one row.
const fileAsFood = (description: string) => {
  const line = rowOf(description);
  fireEvent.click(within(line).getAllByRole("button")[0] as HTMLElement);
  return act(async () => {
    fireEvent.click(within(line).getByRole("option", { name: /Food/ }));
  });
};

const status = () => screen.getByRole("status");
const undoButton = () => screen.getByRole("button", { name: "Undo" });

const press = (target: Element | Window, init: KeyboardEventInit) =>
  act(async () => {
    fireEvent.keyDown(target, { key: "z", ...init });
  });

beforeEach(() => {
  jest.mocked(restoreRows).mockClear();
});

afterEach(() => {
  jest.useRealTimers();
});

describe("the corner message after a category change", () => {
  test("names the row and what it became, with an Undo", async () => {
    renderLedger();
    await fileAsFood("Greggs");

    expect(status()).toHaveTextContent("Greggs → Food");
    expect(undoButton()).toBeInTheDocument();
  });

  // The live region announces the message alone; the buttons beside it
  // would otherwise be read out with every change.
  test("the status region holds the message, not the buttons", async () => {
    renderLedger();
    await fileAsFood("Greggs");

    expect(status()).toHaveTextContent(/^Greggs → Food$/);
    expect(within(status()).queryAllByRole("button")).toEqual([]);
  });

  test("Undo comes before Keep, which names what it keeps", async () => {
    renderLedger();
    await fileAsFood("Greggs");

    const keep = screen.getByRole("button", { name: "Keep Greggs as Food" });
    expect(
      undoButton().compareDocumentPosition(keep) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  // Closing the message from its own button must not drop focus to the page.
  test("Keep closes the message and returns focus to the changed row", async () => {
    renderLedger();
    await fileAsFood("Greggs");
    const keep = screen.getByRole("button", { name: "Keep Greggs as Food" });
    keep.focus();

    fireEvent.click(keep);

    expect(status()).toBeEmptyDOMElement();
    expect(restoreRows).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(
      within(rowOf("Greggs")).getAllByRole("button")[0],
    );
  });

  test("Undo from its button returns focus to the changed row", async () => {
    renderLedger();
    await fileAsFood("Greggs");
    undoButton().focus();

    await act(async () => {
      fireEvent.click(undoButton());
    });

    expect(document.activeElement).toBe(
      within(rowOf("Greggs")).getAllByRole("button")[0],
    );
  });

  test("Undo puts the row back exactly as it was, pencil and all", async () => {
    renderLedger();
    await fileAsFood("Greggs");

    await act(async () => {
      fireEvent.click(undoButton());
    });

    expect(restoreRows).toHaveBeenCalledWith({
      rows: [
        {
          id: "tx1",
          before: {
            categoryId: EATING,
            transferAccountId: null,
            isCategoryConfirmed: false,
            isCategorySuggestedByAi: false,
          },
          after: {
            categoryId: FOOD,
            transferAccountId: null,
            isCategoryConfirmed: true,
            isCategorySuggestedByAi: false,
          },
        },
      ],
    });
    expect(status()).toHaveTextContent("Undone. The row is back as it was.");
    expect(
      within(rowOf("Greggs")).getByRole("button", { name: /Eating out/ }),
    ).toBeInTheDocument();
  });

  test("says when a row changed since kept its newer change", async () => {
    jest
      .mocked(restoreRows)
      .mockResolvedValueOnce({ restored: [], skipped: ["tx1"] });
    renderLedger();
    await fileAsFood("Greggs");

    await act(async () => {
      fireEvent.click(undoButton());
    });

    expect(status()).toHaveTextContent(
      "Nothing undone: the row was changed since.",
    );
  });

  test("a newer change replaces the message, and Undo reverses only that one", async () => {
    renderLedger();
    await fileAsFood("Greggs");
    await fileAsFood("Tesco");

    expect(status()).toHaveTextContent("Tesco → Food");
    await act(async () => {
      fireEvent.click(undoButton());
    });

    expect(restoreRows).toHaveBeenCalledWith({
      rows: [expect.objectContaining({ id: "tx2" })],
    });
  });

  test("a bulk change counts its rows", async () => {
    renderLedger();
    fireEvent.click(screen.getByRole("checkbox", { name: "Select Greggs" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Select Tesco" }));
    fireEvent.click(
      screen.getByRole("button", {
        name: "Set category for selected transactions",
      }),
    );
    await act(async () => {
      fireEvent.click(screen.getByRole("option", { name: /Food/ }));
    });

    expect(status()).toHaveTextContent("2 rows → Food");
  });
});

describe("Ctrl+Z and Cmd+Z", () => {
  test.each([
    ["Ctrl", { ctrlKey: true }],
    ["Cmd", { metaKey: true }],
  ])("%s+Z undoes while the message is showing", async (_key, modifier) => {
    renderLedger();
    await fileAsFood("Greggs");

    await press(document.body, modifier);

    expect(restoreRows).toHaveBeenCalledTimes(1);
  });

  test("leaves typing in the search box to the browser's own undo", async () => {
    renderLedger();
    await fileAsFood("Greggs");

    await press(
      screen.getByPlaceholderText(
        "Search description, note, category or transfer…",
      ),
      { ctrlKey: true },
    );

    expect(restoreRows).not.toHaveBeenCalled();
  });

  test("does nothing once the message has gone", async () => {
    jest.useFakeTimers();
    renderLedger();
    await fileAsFood("Greggs");
    act(() => {
      jest.advanceTimersByTime(8_000);
    });

    await press(document.body, { ctrlKey: true });

    expect(restoreRows).not.toHaveBeenCalled();
  });
});

describe("the countdown", () => {
  // The bar drains while the message waits; hovering stops both, and leaving
  // carries on from where they stopped rather than starting the 8s again.
  test("a pause resumes the time left rather than starting again", async () => {
    jest.useFakeTimers();
    renderLedger();
    await fileAsFood("Greggs");
    const toast = undoButton().closest("[data-ledger-notice]") as HTMLElement;

    act(() => {
      jest.advanceTimersByTime(5_000);
    });
    fireEvent.mouseEnter(toast);
    act(() => {
      jest.advanceTimersByTime(60_000);
    });
    expect(status()).toHaveTextContent("Greggs → Food");

    fireEvent.mouseLeave(toast);
    act(() => {
      jest.advanceTimersByTime(3_100);
    });
    expect(status()).not.toHaveTextContent("Greggs → Food");
  });
});

describe("changed rows stay on screen", () => {
  test("a row filed under Uncategorised only stays after the page stops listing it", async () => {
    const { rerender } = render(ledger(pageOf([TESCO]), { uncat: "1" }));
    await fileAsFood("Tesco");

    // The server's refreshed page no longer has it: it is not uncategorised.
    rerender(ledger(pageOf([]), { uncat: "1" }));

    expect(rowOf("Tesco")).toBeInTheDocument();
    expect(screen.getByText("Total · 1 transaction")).toBeInTheDocument();
  });

  test("it goes once the view changes", async () => {
    const { rerender } = render(ledger(pageOf([TESCO]), { uncat: "1" }));
    await fileAsFood("Tesco");
    rerender(ledger(pageOf([]), { uncat: "1" }));

    rerender(ledger(pageOf([]), {}));

    expect(screen.queryByRole("row", { name: /Tesco/ })).toBeNull();
  });
});
