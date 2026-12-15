// A row's Details: one toggle opens a read-only card (the columns its import
// kept, and its note), and the note editor appears only when asked for. The
// Show strip's Details pill opens that card on every row at once.

import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { ThemeProvider } from "styled-components";
import { setTransactionNote } from "@/app/(app)/transactions/actions";
import { Ledger } from "@/app/(app)/transactions/Ledger";
import { theme } from "@/lib/theme";
import type { LedgerTransaction } from "@/lib/transactions/ledger";
import { parseLedgerUrl } from "@/lib/transactions/ledgerUrl";

const replace = jest.fn();
let currentParams = new URLSearchParams();

jest.mock("next/navigation", () => ({
  useRouter: () => ({ push: jest.fn(), refresh: jest.fn(), replace }),
  useSearchParams: () => currentParams,
}));

jest.mock("@/app/(app)/transactions/actions", () => ({
  bulkDeleteTransactions: jest.fn(),
  bulkSetTransactionCategory: jest.fn(),
  bulkSetTransactionTransfer: jest.fn(),
  createAccountAndTransfer: jest.fn(),
  createAndAssignCategory: jest.fn(),
  setTransactionCategory: jest.fn(),
  setTransactionNote: jest.fn(),
  setTransactionTransfer: jest.fn(),
}));

const ACCOUNT = "22222222-2222-2222-2222-222222222222";

const tx = (
  id: string,
  description: string,
  fields: Pick<LedgerTransaction, "note" | "extra">,
): LedgerTransaction => ({
  id,
  date: "2026-01-15",
  amount: -12.5,
  description,
  categoryId: null,
  transferAccountId: null,
  isCategoryConfirmed: true,
  isCategorySuggestedByAi: false,
  accountId: ACCOUNT,
  accountName: "Current",
  ...fields,
});

const ITEMS = [
  tx("tx1", "Greggs", { note: null, extra: null }),
  tx("tx2", "Tesco", { note: "Weekly shop", extra: null }),
  tx("tx3", "Shell", { note: null, extra: { TYPE: "Card payment" } }),
];

const renderLedger = (search = "") => {
  currentParams = new URLSearchParams(search);
  return render(
    <ThemeProvider theme={theme}>
      <Ledger
        page={{ items: ITEMS, total: ITEMS.length, pairs: null }}
        query={parseLedgerUrl(Object.fromEntries(currentParams.entries()))}
        categories={[]}
        transferAccounts={[{ id: ACCOUNT, name: "Current", kind: "ASSET" }]}
        transfersEnabled={true}
        quickFilterCounts={{
          uncategorized: 3,
          toCheck: 3,
          possibleTransfers: 0,
        }}
      />
    </ThemeProvider>,
  );
};

const rowOf = (description: string) => {
  const row = screen.getByText(description).closest("tr");
  if (!row) throw new Error(`no row for ${description}`);
  return row;
};

const detailsToggle = (description: string) =>
  within(rowOf(description)).getByRole("button", { name: /^Details/ });

const openDetails = (description: string) =>
  fireEvent.click(detailsToggle(description));

const noteEditors = () =>
  screen.queryAllByRole("textbox", { name: /^Note for/ });

beforeEach(() => {
  replace.mockClear();
  jest.mocked(setTransactionNote).mockClear();
  window.history.replaceState(null, "", "/transactions");
});

describe("a row's Details toggle", () => {
  // If wrong, a user sees three different buttons ("+ Note", "Note ●",
  // "Details") for one job, or cannot tell which rows hold a note.
  test("always reads Details, and says when the row holds a note", () => {
    renderLedger();
    expect(detailsToggle("Greggs")).toHaveAccessibleName("Details");
    expect(detailsToggle("Shell")).toHaveAccessibleName("Details");
    expect(detailsToggle("Tesco")).toHaveAccessibleName("Details, with a note");
    expect(detailsToggle("Tesco")).toHaveTextContent(/^Details\s*●$/);
    expect(detailsToggle("Greggs")).not.toHaveTextContent("●");
  });

  // If wrong, opening Details drops the user straight into a text box.
  test("opens a read-only card: the note as text and the kept columns", () => {
    renderLedger();
    openDetails("Tesco");
    expect(detailsToggle("Tesco")).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("Weekly shop")).toBeInTheDocument();
    expect(noteEditors()).toHaveLength(0);

    openDetails("Shell");
    expect(screen.getByText("Card payment")).toBeInTheDocument();
    expect(noteEditors()).toHaveLength(0);
  });

  // If wrong, a row with nothing kept and no note opens to an empty box, with
  // no way to add a note.
  test("on a row with no kept columns and no note, the card holds just Add note", () => {
    renderLedger();
    openDetails("Greggs");
    expect(
      screen.getByRole("button", { name: "Add note for Greggs" }),
    ).toBeInTheDocument();
    expect(noteEditors()).toHaveLength(0);
  });

  // If wrong, the open card stays put when the user asks to fold it away.
  test("a second press folds the card away", () => {
    renderLedger();
    openDetails("Tesco");
    openDetails("Tesco");
    expect(screen.queryByText("Weekly shop")).toBeNull();
    expect(detailsToggle("Tesco")).toHaveAttribute("aria-expanded", "false");
  });
});

describe("adding and editing a note", () => {
  // If wrong, the button promises the wrong thing: "Add" over an existing
  // note, or "Edit" over nothing.
  test("the card offers Add note without a note and Edit note with one", () => {
    renderLedger();
    openDetails("Greggs");
    expect(
      screen.getByRole("button", { name: "Add note for Greggs" }),
    ).toHaveTextContent("Add note");
    openDetails("Tesco");
    expect(
      screen.getByRole("button", { name: "Edit note for Tesco" }),
    ).toHaveTextContent("Edit note");
  });

  // If wrong, Edit note opens a blank box and saving it wipes the note.
  test("Edit note reveals the editor holding the note", () => {
    renderLedger();
    openDetails("Tesco");
    fireEvent.click(
      screen.getByRole("button", { name: "Edit note for Tesco" }),
    );
    expect(screen.getByRole("textbox", { name: "Note for Tesco" })).toHaveValue(
      "Weekly shop",
    );
    // The note is in the box now, not beside it as well.
    expect(screen.queryByText("Weekly shop", { selector: "p" })).toBeNull();
  });

  // If wrong, Cancel saves what was typed, or closes the card altogether.
  test("Cancel goes back to the read-only card and saves nothing", () => {
    renderLedger();
    openDetails("Tesco");
    fireEvent.click(
      screen.getByRole("button", { name: "Edit note for Tesco" }),
    );
    fireEvent.change(screen.getByRole("textbox", { name: "Note for Tesco" }), {
      target: { value: "Changed my mind" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    expect(setTransactionNote).not.toHaveBeenCalled();
    expect(noteEditors()).toHaveLength(0);
    expect(screen.getByText("Weekly shop")).toBeInTheDocument();
    expect(detailsToggle("Tesco")).toHaveAttribute("aria-expanded", "true");
  });

  // If wrong, the note is not stored, or the card closes so the user cannot
  // see what they saved.
  test("Save stores the note and returns to the read-only card showing it", async () => {
    renderLedger();
    openDetails("Greggs");
    fireEvent.click(
      screen.getByRole("button", { name: "Add note for Greggs" }),
    );
    fireEvent.change(screen.getByRole("textbox", { name: "Note for Greggs" }), {
      target: { value: "  Lunch with Sam  " },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Save" }));
    });

    expect(setTransactionNote).toHaveBeenCalledWith({
      transactionId: "tx1",
      note: "Lunch with Sam",
    });
    expect(noteEditors()).toHaveLength(0);
    expect(screen.getByText("Lunch with Sam")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Edit note for Greggs" }),
    ).toBeInTheDocument();
    expect(detailsToggle("Greggs")).toHaveAccessibleName(
      "Details, with a note",
    );
  });
});

describe("the Details pill", () => {
  const pill = () =>
    within(screen.getByRole("group", { name: "Show" })).getByRole("button", {
      name: "Details",
    });

  // If wrong, turning Details on leaves the URL alone, so a reload or a
  // shared link loses the view, or it refetches the whole ledger for a
  // change that is only how the page looks.
  test("pressing it records details=1 in the URL, without a server round trip", () => {
    renderLedger("page=2");
    expect(pill()).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(pill());
    expect(window.location.search).toBe("?page=2&details=1");
    expect(replace).not.toHaveBeenCalled();
  });

  // If wrong, the pill looks off while every card is open, or pressing it
  // again cannot turn the view back off.
  test("is pressed by details=1, and pressing it again clears only that", () => {
    renderLedger("check=1&details=1");
    expect(pill()).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(pill());
    expect(window.location.search).toBe("?check=1");
  });

  // If wrong, a user with Details on sorts the ledger and every card shuts:
  // the new address left the pill behind.
  test("stays on through a sort", () => {
    renderLedger("check=1&details=1");
    fireEvent.click(screen.getByRole("columnheader", { name: /^Amount/ }));
    expect(replace).toHaveBeenCalledWith(
      "/transactions?check=1&sort=amount&details=1",
      { scroll: false },
    );
  });

  // If wrong, the pill shows a count, reading as a filter that narrows the
  // ledger when it only changes how the rows look.
  test("carries no count", () => {
    renderLedger();
    expect(pill()).toHaveTextContent(/^Details$/);
  });

  // If wrong, Details on still leaves the user opening rows one by one.
  test("opens the read-only card on every row", () => {
    renderLedger("details=1");
    for (const description of ["Greggs", "Tesco", "Shell"]) {
      expect(detailsToggle(description)).toHaveAttribute(
        "aria-expanded",
        "true",
      );
    }
    expect(screen.getByText("Weekly shop")).toBeInTheDocument();
    expect(screen.getByText("Card payment")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Add note for Greggs" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Edit note for Tesco" }),
    ).toBeInTheDocument();
    expect(noteEditors()).toHaveLength(0);
  });

  // If wrong, two half-written notes are open at once and one Save is
  // ambiguous about which it stores.
  test("only one note editor is open at a time", () => {
    renderLedger("details=1");
    fireEvent.click(
      screen.getByRole("button", { name: "Add note for Greggs" }),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Edit note for Tesco" }),
    );

    expect(noteEditors()).toHaveLength(1);
    expect(screen.getByRole("textbox", { name: "Note for Tesco" })).toHaveValue(
      "Weekly shop",
    );
    // Greggs is back to its read-only card, Add note and all.
    expect(
      screen.getByRole("button", { name: "Add note for Greggs" }),
    ).toBeInTheDocument();
  });

  // If wrong, with Details on one card cannot be folded away on its own.
  test("a row's toggle still folds its own card away", () => {
    renderLedger("details=1");
    openDetails("Tesco");
    expect(screen.queryByText("Weekly shop")).toBeNull();
    expect(screen.getByText("Card payment")).toBeInTheDocument();
  });
});
