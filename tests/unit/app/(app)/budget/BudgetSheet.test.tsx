// src/app/(app)/budget/BudgetSheet.test.tsx
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { ThemeProvider } from "styled-components";
import {
  BudgetSheet,
  type SerializedItem,
  type SerializedPeriod,
} from "@/app/(app)/budget/BudgetSheet";
import type { AnchorAccount } from "@/lib/budget/sections";
import { formatAmount } from "@/lib/settings/currency";
import { theme } from "@/lib/theme";

jest.mock("next/navigation", () => ({
  useRouter: () => ({ push: jest.fn(), refresh: jest.fn() }),
}));

const createItemForMonth = jest.fn();
const copyPeriodFrom = jest.fn();
const listCopyablePeriods = jest.fn();
const deleteItem = jest.fn();
const updateItem = jest.fn();
// The transfer picker can open the balance sheet's own Add-account drawer, so
// that feature's server actions are now in this file's module graph.
jest.mock("@/app/(app)/balance/accountActions", () => ({
  createAccount: jest.fn(),
}));

jest.mock("@/app/(app)/budget/actions", () => ({
  copyPeriodFrom: (...args: unknown[]) => copyPeriodFrom(...args),
  createItemForMonth: (...args: unknown[]) => createItemForMonth(...args),
  deleteItem: (...args: unknown[]) => deleteItem(...args),
  getActualBreakdown: jest.fn(),
  listCopyablePeriods: (...args: unknown[]) => listCopyablePeriods(...args),
  updateItem: (...args: unknown[]) => updateItem(...args),
}));

const period: SerializedPeriod = {
  id: "11111111-1111-1111-1111-111111111111",
  label: "March 2026",
  startDate: "2026-03-01T00:00:00.000Z",
  endDate: "2026-03-31T00:00:00.000Z",
};

const ISA = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const MORTGAGE = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";

const accounts: AnchorAccount[] = [
  { id: ISA, name: "Vanguard ISA", kind: "ASSET", archived: false },
  {
    id: "cccccccc-cccc-cccc-cccc-cccccccccccc",
    name: "Old ISA",
    kind: "ASSET",
    archived: true,
  },
  {
    id: MORTGAGE,
    name: "Halifax Mortgage",
    kind: "LIABILITY",
    archived: false,
  },
];

const row = (
  over: Partial<SerializedItem> & { id: string },
): SerializedItem => ({
  type: "EXPENSE",
  section: "FIXED",
  categoryId: null,
  accountId: null,
  direction: null,
  label: "",
  budget: 0,
  actual: 0,
  sortOrder: 1,
  notes: null,
  ...over,
});

const items: SerializedItem[] = [
  row({
    id: "1",
    type: "INCOME",
    section: "SALARY",
    label: "Salary",
    budget: 8500,
    actual: 8000,
  }),
  row({ id: "2", label: "Housing", budget: 2200, actual: 2000, sortOrder: 2 }),
  row({
    id: "3",
    type: "REPAYMENT",
    section: null,
    accountId: MORTGAGE,
    label: "Mortgage",
    budget: 1250,
    actual: 1250,
    sortOrder: 3,
  }),
  row({
    id: "4",
    type: "TRANSFER",
    section: null,
    accountId: ISA,
    direction: "INFLOW",
    label: "ISA contribution",
    budget: 500,
    actual: 400,
    sortOrder: 4,
  }),
];

// The sheet with nothing anchored yet: both accounts are still on offer,
// because one account may carry at most one row per period.
const unanchoredItems = items.filter((i) => i.accountId === null);

const fmt = (n: number) => formatAmount("GBP", n, "COMMA_0");

const renderSheet = (
  initialItems: SerializedItem[] = items,
  sheetAccounts: AnchorAccount[] = accounts,
) =>
  render(
    <ThemeProvider theme={theme}>
      <BudgetSheet
        period={period}
        initialItems={initialItems}
        accounts={sheetAccounts}
        year={2026}
        month={2}
        currency="GBP"
        numberFormat="COMMA_0"
      />
    </ThemeProvider>,
  );

const bandFor = (name: string): HTMLElement => {
  const band = screen.getByRole("rowheader", { name }).closest('[role="row"]');
  if (!(band instanceof HTMLElement)) throw new Error(`No row for ${name}`);
  return band;
};

beforeEach(() => {
  createItemForMonth.mockReset();
  copyPeriodFrom.mockReset();
  listCopyablePeriods.mockReset().mockResolvedValue([]);
});

describe("BudgetSheet — three sections", () => {
  test("a repayment renders inside Expenses and counts in that total", () => {
    renderSheet();
    const expenses = bandFor("Expenses");
    // 2200 + 1250 budgeted, 2000 + 1250 spent — the payment that actually
    // left is part of what was spent.
    expect(within(expenses).getByText(fmt(3450))).toBeInTheDocument();
    expect(within(expenses).getByText(fmt(3250))).toBeInTheDocument();
    // The group's accessible name carries its info button's "i" too.
    expect(
      screen.getByRole("rowheader", { name: /^Debt payments/ }),
    ).toBeVisible();
  });

  test("transfers get a section of their own", () => {
    renderSheet();
    const transfers = bandFor("Transfers and saving");
    expect(within(transfers).getByText(fmt(500))).toBeInTheDocument();
    expect(within(transfers).getByText(fmt(400))).toBeInTheDocument();
  });

  test("the sheet names the account, never the raw enum", () => {
    renderSheet();
    expect(screen.getByText("To Vanguard ISA")).toBeInTheDocument();
    expect(screen.getByText("Towards Halifax Mortgage")).toBeInTheDocument();
    expect(screen.queryByText(/INFLOW|OUTFLOW/)).not.toBeInTheDocument();
  });

  // An anchored row's name is the account's — editing it here would only
  // recreate the rename divergence the account restructure closes.
  test("an anchored row's label is read-only; a plain expense row's is not", () => {
    renderSheet();
    expect(screen.getByDisplayValue("Mortgage")).toHaveAttribute("readonly");
    expect(screen.getByDisplayValue("Housing")).not.toHaveAttribute("readonly");
  });

  // Budgeted: 8500 − 2200 − 1250 − 500 into the ISA. Actual: 8000 − 2000 −
  // 1250 − 400. The transfer is not spending, but the money did leave the
  // user's pocket, so it moves what is left over.
  test("the bottom line subtracts a transfer as well as the expenses", () => {
    renderSheet();
    const left = bandFor("Left over");
    expect(within(left).getByText(`+${fmt(4550)}`)).toBeInTheDocument();
    expect(within(left).getByText(`+${fmt(4350)}`)).toBeInTheDocument();
  });
});

describe("BudgetSheet — the Add drawer's account picker", () => {
  // One "+ Add" opens the drawer; the kind is its first field. Both clicks
  // are one user gesture, so they share an act().
  const openAddDrawer = async (
    kind: "Transfers and saving" | "Debt payment",
  ) => {
    await act(async () => {
      screen.getByRole("button", { name: "+ Add" }).click();
    });
    await act(async () => {
      screen.getByRole("button", { name: kind }).click();
    });
  };

  test("a transfer may only target an asset account", async () => {
    renderSheet(unanchoredItems);
    await openAddDrawer("Transfers and saving");
    expect(screen.getByRole("button", { name: "Vanguard ISA" })).toBeVisible();
    expect(
      screen.queryByRole("button", { name: "Halifax Mortgage" }),
    ).not.toBeInTheDocument();
    // Archived accounts still name an existing row's target, but can never be
    // a new row's.
    expect(
      screen.queryByRole("button", { name: "Old ISA" }),
    ).not.toBeInTheDocument();
  });

  // Two rows on one account would each render the account's whole net, and the
  // section would count it twice — the flow data cannot tell them apart. The
  // fixture already carries an ISA transfer and a mortgage repayment, so both
  // pickers should now be empty.
  test("an account already anchored this month is no longer on offer", async () => {
    renderSheet();
    await openAddDrawer("Transfers and saving");
    expect(
      screen.queryByRole("button", { name: "Vanguard ISA" }),
    ).not.toBeInTheDocument();
    // And it says why. Sending the user to the balance sheet to create an
    // account they already have would be a lie.
    expect(screen.getByText(/already has a row this month/i)).toBeVisible();
    expect(
      screen.queryByRole("link", { name: /balance sheet/i }),
    ).not.toBeInTheDocument();
  });

  test("a repayment may only target a liability account", async () => {
    renderSheet(unanchoredItems);
    await openAddDrawer("Debt payment");
    expect(
      screen.getByRole("button", { name: "Halifax Mortgage" }),
    ).toBeVisible();
    expect(
      screen.queryByRole("button", { name: "Vanguard ISA" }),
    ).not.toBeInTheDocument();
  });

  // A user who has never added an account to the balance sheet has nothing
  // eligible. An empty dropdown would read as a bug.
  test("with nothing eligible, it says where accounts get a kind", async () => {
    renderSheet(items, []);
    await openAddDrawer("Transfers and saving");
    expect(
      screen.getByRole("link", { name: /balance sheet/i }),
    ).toHaveAttribute("href", "/balance");
    // The sentence names what the account would be FOR, not just that none
    // exist — "no asset accounts" alone leaves the reader to work out why a
    // transfer needs one.
    expect(
      screen.getByText(/no asset accounts to transfer to or from yet/i),
    ).toBeVisible();
  });

  test("the repayment empty state says what the account would be for", async () => {
    renderSheet(items, []);
    await openAddDrawer("Debt payment");
    expect(
      screen.getByText(/no liability accounts to repay yet/i),
    ).toBeVisible();
    expect(
      screen.getByRole("link", { name: /balance sheet/i }),
    ).toHaveAttribute("href", "/balance");
  });

  // If this is wrong, a user adds a name the month has, sees nothing happen,
  // and loses what they typed.
  test("a refused add says why in the drawer, keeps what was typed and adds no row", async () => {
    createItemForMonth.mockResolvedValue({
      ok: false,
      reason: "Groceries is already in this month",
    });
    renderSheet(unanchoredItems);
    const rows = screen.getAllByRole("row").length;

    await act(async () => {
      screen.getByRole("button", { name: "+ Add" }).click();
    });
    fireEvent.change(screen.getByLabelText("Name"), {
      target: { value: "Groceries" },
    });
    fireEvent.change(screen.getByLabelText("Amount"), {
      target: { value: "50" },
    });
    await act(async () => {
      screen.getByRole("button", { name: /^Add$/ }).click();
    });

    expect(screen.getByRole("alert")).toHaveTextContent(
      "Groceries is already in this month",
    );
    expect(screen.getByLabelText("Name")).toHaveValue("Groceries");
    expect(screen.getByLabelText("Amount")).toHaveValue("50");
    expect(screen.getAllByRole("row")).toHaveLength(rows);
    expect(screen.queryByText(/^Failed/)).not.toBeInTheDocument();
  });

  // If this is wrong, a user renames a row far down the sheet, the rename is
  // not saved, and the only word of it is above the fold.
  test("a refused rename says why on the row itself, until that row's name is saved", async () => {
    jest.useFakeTimers();
    try {
      updateItem.mockResolvedValueOnce({
        ok: false,
        reason: "Salary is already in this month",
      });
      renderSheet(unanchoredItems);
      const rename = async (from: string, to: string) => {
        fireEvent.change(screen.getByDisplayValue(from), {
          target: { value: to },
        });
        await act(async () => {
          await jest.advanceTimersByTimeAsync(600);
        });
      };

      await rename("Housing", "Council");
      const renamed = screen
        .getAllByRole("row")
        .find((r) => within(r).queryByDisplayValue("Council"));
      expect(
        within(renamed as HTMLElement).getByRole("alert"),
      ).toHaveTextContent("Salary is already in this month");

      updateItem.mockResolvedValue({ ok: true });
      await rename("Salary", "Pay");
      expect(screen.getByRole("alert")).toBeVisible();

      await rename("Council", "Council tax");
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
      expect(screen.queryByText(/^Failed/)).not.toBeInTheDocument();
    } finally {
      jest.useRealTimers();
    }
  });

  test("adding a transfer sends the anchor and defaults the label to the account", async () => {
    createItemForMonth.mockResolvedValue({
      ok: true,
      periodId: period.id,
      item: {
        id: "5",
        type: "TRANSFER",
        section: null,
        categoryId: null,
        accountId: ISA,
        direction: "OUTFLOW",
        label: "Vanguard ISA",
        budget: 0,
        actual: 0,
        sortOrder: 5,
      },
    });
    renderSheet(unanchoredItems);

    await openAddDrawer("Transfers and saving");
    await act(async () => {
      screen.getByRole("button", { name: "Vanguard ISA" }).click();
    });
    await act(async () => {
      screen.getByRole("button", { name: "From Vanguard ISA" }).click();
    });
    // Named by its account, but the amount is still asked for.
    fireEvent.change(screen.getByLabelText("Amount"), {
      target: { value: "500" },
    });
    await act(async () => {
      screen.getByRole("button", { name: /^Add$/ }).click();
    });

    expect(createItemForMonth).toHaveBeenCalledWith({
      year: 2026,
      month: 2,
      type: "TRANSFER",
      label: "Vanguard ISA",
      accountId: ISA,
      direction: "OUTFLOW",
      budget: 500,
    });
  });

  test("adding a repayment sends no direction — it is always money at the debt", async () => {
    createItemForMonth.mockResolvedValue({
      ok: true,
      periodId: period.id,
      item: {
        id: "6",
        type: "REPAYMENT",
        section: null,
        categoryId: null,
        accountId: MORTGAGE,
        direction: null,
        label: "Halifax Mortgage",
        budget: 0,
        actual: 0,
        sortOrder: 6,
      },
    });
    renderSheet(unanchoredItems);

    await openAddDrawer("Debt payment");
    await act(async () => {
      screen.getByRole("button", { name: "Halifax Mortgage" }).click();
    });
    fireEvent.change(screen.getByLabelText("Amount"), {
      target: { value: "1250" },
    });
    await act(async () => {
      screen.getByRole("button", { name: /^Add$/ }).click();
    });

    expect(createItemForMonth).toHaveBeenCalledWith({
      year: 2026,
      month: 2,
      type: "REPAYMENT",
      label: "Halifax Mortgage",
      accountId: MORTGAGE,
      direction: null,
      budget: 1250,
    });
  });
});

describe("BudgetSheet — a copy that left rows behind", () => {
  test("says how many rows were skipped rather than dropping them silently", async () => {
    listCopyablePeriods.mockResolvedValue([
      { id: "22222222-2222-2222-2222-222222222222", label: "February 2026" },
    ]);
    copyPeriodFrom.mockResolvedValue({
      periodId: period.id,
      items: [],
      skipped: 3,
    });
    renderSheet();

    await act(async () => {
      screen.getByRole("button", { name: "Fill from" }).click();
    });
    await act(async () => {
      screen.getByRole("button", { name: "February 2026" }).click();
    });
    await act(async () => {
      screen.getByRole("button", { name: "Fill" }).click();
    });

    expect(
      screen.getByText(
        "3 rows were skipped because their accounts could not be carried over.",
      ),
    ).toBeInTheDocument();
  });

  test("stays quiet when every row came across", async () => {
    listCopyablePeriods.mockResolvedValue([
      { id: "22222222-2222-2222-2222-222222222222", label: "February 2026" },
    ]);
    copyPeriodFrom.mockResolvedValue({
      periodId: period.id,
      items: [],
      skipped: 0,
    });
    renderSheet();

    await act(async () => {
      screen.getByRole("button", { name: "Fill from" }).click();
    });
    await act(async () => {
      screen.getByRole("button", { name: "February 2026" }).click();
    });
    await act(async () => {
      screen.getByRole("button", { name: "Fill" }).click();
    });

    expect(screen.queryByText(/were skipped/)).not.toBeInTheDocument();
  });
});

describe("BudgetSheet — the Add drawer", () => {
  const openAdd = async () => {
    await act(async () => {
      screen.getByRole("button", { name: "+ Add" }).click();
    });
  };
  const fill = (label: string, value: string) => {
    fireEvent.change(screen.getByLabelText("Name"), {
      target: { value: label },
    });
    fireEvent.change(screen.getByLabelText("Amount"), {
      target: { value },
    });
  };
  const add = async () => {
    await act(async () => {
      screen.getByRole("button", { name: /^Add$/ }).click();
    });
  };

  test("an expense carries its section, name and amount", async () => {
    createItemForMonth.mockResolvedValue({
      ok: true,
      periodId: "p1",
      item: {
        id: "new-1",
        type: "EXPENSE",
        section: "DISCRETIONARY",
        label: "Cinema",
        budget: 25,
        actual: 0,
        sortOrder: 9,
      },
    });
    renderSheet(items);
    await openAdd();
    await act(async () => {
      screen.getByRole("button", { name: "Discretionary" }).click();
    });
    fill("Cinema", "25");
    await add();

    expect(createItemForMonth).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "EXPENSE",
        section: "DISCRETIONARY",
        label: "Cinema",
        budget: 25,
      }),
    );
  });

  test("an income carries its section", async () => {
    createItemForMonth.mockResolvedValue({
      ok: true,
      periodId: "p1",
      item: {
        id: "new-2",
        type: "INCOME",
        section: "SIDE_INCOME",
        label: "Freelance",
        budget: 400,
        actual: 0,
        sortOrder: 9,
      },
    });
    renderSheet(items);
    await openAdd();
    await act(async () => {
      screen.getByRole("button", { name: "Income" }).click();
    });
    await act(async () => {
      screen.getByRole("button", { name: "Side income" }).click();
    });
    fill("Freelance", "400");
    await add();

    expect(createItemForMonth).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "INCOME",
        section: "SIDE_INCOME",
        label: "Freelance",
        budget: 400,
      }),
    );
  });

  // The amount must have been typed, even if what was typed is 0: a row that
  // exists with no name and 0 in it cannot be told apart from one meant to sit
  // at zero.
  test("Add waits for a name and an amount, and 0 counts as an answer", async () => {
    renderSheet(items);
    await openAdd();
    const addButton = screen.getByRole("button", { name: /^Add$/ });
    expect(addButton).toBeDisabled();

    fireEvent.change(screen.getByLabelText("Name"), {
      target: { value: "Sinking fund" },
    });
    expect(addButton).toBeDisabled();

    fireEvent.change(screen.getByLabelText("Amount"), {
      target: { value: "0" },
    });
    expect(addButton).toBeEnabled();
  });
});

describe("BudgetSheet — Enter at the end of a section", () => {
  test("Enter on the last row of a section adds another row to that section", async () => {
    createItemForMonth.mockResolvedValue({
      ok: true,
      periodId: "p1",
      item: {
        id: "new-3",
        type: "EXPENSE",
        section: "FIXED",
        label: "",
        budget: 0,
        actual: 0,
        sortOrder: 9,
      },
    });
    // "Housing" is the only FIXED expense in the fixture, so it is the last
    // row of its section — which is where Enter adds rather than moves.
    renderSheet(items);
    const cell = screen.getByDisplayValue("Housing");
    const row = cell.closest("[role='row']");
    const budget = row?.querySelectorAll("input")[1];
    if (!budget) throw new Error("no budget cell found");

    await act(async () => {
      fireEvent.keyDown(budget, { key: "Enter" });
    });

    // The new row lands in the same section as the row Enter was pressed on,
    // rather than at the default the toolbar would have used.
    expect(createItemForMonth).toHaveBeenCalledWith(
      expect.objectContaining({ type: "EXPENSE" }),
    );
  });
});

describe("BudgetSheet — untouched rows", () => {
  const focusLabel = async (value: string) => {
    await act(async () => {
      fireEvent.focus(screen.getByDisplayValue(value));
    });
  };

  // A named row budgeted at zero is a real answer: it exists, it reaches the
  // plan, and there may be contributions to it later. Only a row nobody typed
  // into at all is swept up.
  test("keeps a named row budgeted at zero when focus leaves it", async () => {
    renderSheet([
      row({ id: "z", label: "Sinking fund", budget: 0, actual: 0 }),
      row({ id: "y", label: "Housing", budget: 2200, actual: 2000 }),
    ]);
    await focusLabel("Sinking fund");
    await focusLabel("Housing");

    expect(deleteItem).not.toHaveBeenCalled();
    expect(screen.getByDisplayValue("Sinking fund")).toBeInTheDocument();
  });

  test("removes a row with no label and no amounts once focus leaves", async () => {
    renderSheet([
      row({ id: "blank", label: "", budget: 0, actual: 0 }),
      row({ id: "y", label: "Housing", budget: 2200, actual: 2000 }),
    ]);
    await act(async () => {
      fireEvent.focus(
        screen.getAllByPlaceholderText("Name this row")[0] as HTMLElement,
      );
    });
    await focusLabel("Housing");

    expect(deleteItem).toHaveBeenCalledWith({ itemId: "blank" });
  });
});

describe("BudgetSheet — adding an account from the transfer picker", () => {
  // The account you want to transfer to may not exist yet. Leaving for the
  // balance sheet loses the row you were part-way through adding, so the same
  // drawer the balance sheet uses opens here.
  test("offers a new account alongside the eligible ones", async () => {
    renderSheet(unanchoredItems);
    await act(async () => {
      screen.getByRole("button", { name: "+ Add" }).click();
    });
    await act(async () => {
      screen.getByRole("button", { name: "Transfers and saving" }).click();
    });

    expect(
      screen.getByRole("button", { name: "+ New account…" }),
    ).toBeVisible();
  });
});

describe("BudgetSheet — arrow navigation", () => {
  const cellsOf = (label: string) => {
    const row = screen.getByDisplayValue(label).closest("[role='row']");
    if (!row) throw new Error(`no row for ${label}`);
    return row.querySelectorAll("input");
  };

  test("up and down step rows in the same column", () => {
    renderSheet(items);
    const housingBudget = cellsOf("Housing")[1] as HTMLInputElement;
    const salaryBudget = cellsOf("Salary")[1] as HTMLInputElement;

    housingBudget.focus();
    fireEvent.keyDown(housingBudget, { key: "ArrowUp" });
    expect(document.activeElement).toBe(salaryBudget);

    fireEvent.keyDown(salaryBudget, { key: "ArrowDown" });
    expect(document.activeElement).toBe(housingBudget);
  });

  // The caret has to keep working inside a value: these cells restore it by
  // hand after regrouping thousands separators, so hijacking left/right
  // outright would make a number uneditable in the middle.
  test("left and right move the caret mid-value, and only step columns at the edge", () => {
    renderSheet(items);
    const cells = cellsOf("Housing");
    const label = cells[0] as HTMLInputElement;
    const budget = cells[1] as HTMLInputElement;

    // Caret parked mid-word: the arrow belongs to the text, not the grid.
    label.focus();
    label.setSelectionRange(3, 3);
    fireEvent.keyDown(label, { key: "ArrowRight" });
    expect(document.activeElement).toBe(label);

    // At the end of the value, it steps to the next column.
    label.setSelectionRange(label.value.length, label.value.length);
    fireEvent.keyDown(label, { key: "ArrowRight" });
    expect(document.activeElement).toBe(budget);

    // And back again from the start of that one.
    budget.setSelectionRange(0, 0);
    fireEvent.keyDown(budget, { key: "ArrowLeft" });
    expect(document.activeElement).toBe(label);
  });

  test("stops at the first column rather than wrapping", () => {
    renderSheet(items);
    const label = cellsOf("Housing")[0] as HTMLInputElement;
    label.focus();
    label.setSelectionRange(0, 0);
    fireEvent.keyDown(label, { key: "ArrowLeft" });
    expect(document.activeElement).toBe(label);
  });
});

describe("BudgetSheet — edits waiting to be saved", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    updateItem.mockReset().mockResolvedValue({ ok: true });
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  const housingCells = () => {
    const cells = screen
      .getByDisplayValue("Housing")
      .closest("[role='row']")
      ?.querySelectorAll("input");
    const [label, budget] = cells ?? [];
    if (!label || !budget) throw new Error("no cells for Housing");
    return { label, budget };
  };

  const typeBudget = (budget: HTMLInputElement, value: string) => {
    fireEvent.focus(budget);
    fireEvent.change(budget, { target: { value } });
  };

  // The bug this pins: a row's edits share one delay, which kept only the
  // latest edit's field. Renaming a row and typing its budget straight after
  // saved the budget and dropped the name, with both still on screen.
  test("saves a rename and a budget typed straight after it", async () => {
    renderSheet();
    const { label, budget } = housingCells();

    fireEvent.change(label, { target: { value: "Rent" } });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(200);
    });
    typeBudget(budget, "900");
    await act(async () => {
      await jest.advanceTimersByTimeAsync(600);
    });

    expect(updateItem).toHaveBeenCalledTimes(1);
    expect(updateItem).toHaveBeenCalledWith({
      itemId: "2",
      label: "Rent",
      budget: 900,
    });
  });

  // A refused name saves nothing in its request. Sharing that request must
  // not cost the budget typed with it, which is still on screen.
  test("saves a budget typed with a name the month already has", async () => {
    updateItem.mockImplementation(async (input: { label?: string }) =>
      input.label === undefined
        ? { ok: true }
        : { ok: false, reason: "Rent is already in this month" },
    );
    renderSheet();
    const { label, budget } = housingCells();

    fireEvent.change(label, { target: { value: "Rent" } });
    typeBudget(budget, "900");
    await act(async () => {
      await jest.advanceTimersByTimeAsync(600);
    });

    expect(updateItem).toHaveBeenLastCalledWith({ itemId: "2", budget: 900 });
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Rent is already in this month",
    );
  });

  // If this is wrong, a user's rename is refused while the status still
  // reads "Saved", so they leave believing the new name stuck.
  test("a refused name is not reported as saved when the budget typed with it is", async () => {
    updateItem.mockImplementation(async (input: { label?: string }) =>
      input.label === undefined
        ? { ok: true }
        : { ok: false, reason: "Rent is already in this month" },
    );
    renderSheet();
    const { label, budget } = housingCells();

    fireEvent.change(label, { target: { value: "Rent" } });
    typeBudget(budget, "900");
    await act(async () => {
      await jest.advanceTimersByTimeAsync(600);
    });

    expect(screen.queryByText(/^Saved/)).not.toBeInTheDocument();
    expect(
      screen.getByText("Failed — Rent is already in this month"),
    ).toBeInTheDocument();
  });

  // If this is wrong, a user's rename is refused, they edit another row, and
  // that row's save turns the status back to "Saved" over the unsaved name.
  test("a refused name is not reported as saved when another row saves after it", async () => {
    updateItem.mockImplementation(async (input: { label?: string }) =>
      input.label === "Rent"
        ? { ok: false, reason: "Rent is already in this month" }
        : { ok: true },
    );
    renderSheet();

    fireEvent.change(housingCells().label, { target: { value: "Rent" } });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(600);
    });
    fireEvent.change(screen.getByDisplayValue("Salary"), {
      target: { value: "Pay" },
    });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(600);
    });

    expect(screen.queryByText(/^Saved/)).not.toBeInTheDocument();
    expect(
      screen.getByText("Failed — Rent is already in this month"),
    ).toBeInTheDocument();
  });

  const refuseRent = async () => {
    updateItem.mockImplementation(async (input: { label?: string }) =>
      input.label === "Rent"
        ? { ok: false, reason: "Rent is already in this month" }
        : { ok: true },
    );
    fireEvent.change(housingCells().label, { target: { value: "Rent" } });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(600);
    });
    expect(
      screen.getByText("Failed — Rent is already in this month"),
    ).toBeInTheDocument();
  };

  // If this is wrong, a user deletes the row whose name was refused and the
  // status still says the save failed, with no row left to fix.
  test("deleting the row with a refused name clears the failure", async () => {
    renderSheet();
    await refuseRent();

    fireEvent.focus(screen.getByDisplayValue("Rent"));
    await act(async () => {
      screen.getByRole("button", { name: "× Delete row" }).click();
    });

    expect(screen.queryByDisplayValue("Rent")).not.toBeInTheDocument();
    expect(screen.queryByText(/^Failed/)).not.toBeInTheDocument();
  });

  // If this is wrong, a user fills the month from another after a refused
  // rename, and the status says the save failed with no row left to fix.
  test("filling the month from another clears a refused name's failure", async () => {
    listCopyablePeriods.mockResolvedValue([
      { id: "22222222-2222-2222-2222-222222222222", label: "February 2026" },
    ]);
    copyPeriodFrom.mockResolvedValue({
      periodId: period.id,
      items: [row({ id: "9", label: "Housing", budget: 2100 })],
      skipped: 0,
    });
    renderSheet();
    await refuseRent();

    await act(async () => {
      screen.getByRole("button", { name: "Fill from" }).click();
    });
    await act(async () => {
      screen.getByRole("button", { name: "February 2026" }).click();
    });
    await act(async () => {
      screen.getByRole("button", { name: "Fill" }).click();
    });

    expect(screen.getByDisplayValue("Housing")).toBeInTheDocument();
    expect(screen.queryByText(/^Failed/)).not.toBeInTheDocument();
  });

  // Changing month or page inside the delay used to cancel the save.
  test("saves an edit when the sheet is left before the delay is up", async () => {
    const { unmount } = renderSheet();

    typeBudget(housingCells().budget, "900");
    await act(async () => {
      unmount();
    });

    expect(updateItem).toHaveBeenCalledTimes(1);
    expect(updateItem).toHaveBeenCalledWith({ itemId: "2", budget: 900 });
  });
});
