// The controls card: everything that acts on the ledger, in one bounded
// surface separated from the table. It is contextual — with a selection the
// search box becomes the categorize box, because once rows are selected you
// have already found them and the box's job changes.

import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { ThemeProvider } from "styled-components";
import {
  bulkSetTransactionCategory,
  setTransactionCategory,
} from "@/app/(app)/transactions/actions";
import { Ledger } from "@/app/(app)/transactions/Ledger";
import { theme } from "@/lib/theme";
import { parseLedgerUrl } from "@/lib/transactions/ledgerUrl";
import type { QuickFilterCounts } from "@/lib/transactions/quickFilters";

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

const renderLedger = (search = "", counts: Partial<QuickFilterCounts> = {}) => {
  currentParams = new URLSearchParams(search);
  return render(
    <ThemeProvider theme={theme}>
      <Ledger
        page={{
          items: [
            {
              id: "tx1",
              date: "2026-01-15",
              amount: -12.5,
              description: "Greggs",
              categoryId: null,
              transferAccountId: null,
              isCategoryConfirmed: true,
              isCategorySuggestedByAi: false,
              accountId: ACCOUNT,
              accountName: "Current",
              note: null,
              extra: null,
            },
            {
              id: "tx2",
              date: "2026-01-16",
              amount: -7.5,
              description: "Tesco",
              categoryId: null,
              transferAccountId: null,
              isCategoryConfirmed: true,
              isCategorySuggestedByAi: false,
              accountId: ACCOUNT,
              accountName: "Current",
              note: null,
              extra: null,
            },
          ],
          total: 2,
          pairs: null,
        }}
        query={parseLedgerUrl(Object.fromEntries(currentParams.entries()))}
        categories={[
          {
            id: "33333333-3333-3333-3333-333333333333",
            label: "Food",
            type: "EXPENSE",
            section: "Variable",
          },
        ]}
        transferAccounts={[{ id: ACCOUNT, name: "Current", kind: "ASSET" }]}
        transfersEnabled={true}
        quickFilterCounts={{
          uncategorized: 12,
          toCheck: 15,
          possibleTransfers: 2,
          ...counts,
        }}
      />
    </ThemeProvider>,
  );
};

const selectRow = (description: string) =>
  fireEvent.click(
    screen.getByRole("checkbox", { name: `Select ${description}` }),
  );

const FOOD = "33333333-3333-3333-3333-333333333333";

// Picks Food from the category box on one row, not from the controls card.
const categoriseOnRow = (description: string) => {
  const row = screen.getByRole("row", { name: new RegExp(description) });
  fireEvent.click(
    within(row).getByRole("button", { name: "— Uncategorised —" }),
  );
  // The pick starts a transition around the server action; act lets it settle.
  return act(async () => {
    fireEvent.click(within(row).getByRole("option", { name: /Food/ }));
  });
};

beforeEach(() => {
  replace.mockClear();
  jest.mocked(bulkSetTransactionCategory).mockClear();
  jest.mocked(setTransactionCategory).mockClear();
});

describe("ledger controls card", () => {
  test("with no selection it offers only filtering and search", () => {
    renderLedger();
    expect(screen.getByRole("button", { name: "Filters" })).toBeInTheDocument();
    expect(
      screen.getByPlaceholderText(
        "Search description, note, category or transfer…",
      ),
    ).toBeInTheDocument();
    // Destructive and selection-only actions do not sit greyed out waiting.
    expect(screen.queryByRole("button", { name: "Delete…" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Clear" })).toBeNull();
  });

  test("the uncategorized toggle has moved into the drawer", () => {
    renderLedger();
    expect(
      screen.queryByRole("checkbox", { name: "Uncategorised only" }),
    ).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Filters" }));
    expect(
      screen.getByRole("checkbox", { name: "Uncategorised only" }),
    ).toBeInTheDocument();
  });

  test("selecting a row turns the search box into the categorize box", () => {
    renderLedger();
    selectRow("Greggs");

    expect(screen.getByText("1 selected")).toBeInTheDocument();
    // Hidden, not unmounted — see the surviving-search test below.
    expect(
      screen.getByPlaceholderText(
        "Search description, note, category or transfer…",
      ),
    ).not.toBeVisible();
    expect(
      screen.getByRole("button", {
        name: "Set category for selected transactions",
      }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Delete…" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Clear" })).toBeInTheDocument();
  });

  test("the count tracks the selection", () => {
    renderLedger();
    selectRow("Greggs");
    selectRow("Tesco");
    expect(screen.getByText("2 selected")).toBeInTheDocument();
  });

  test("clearing the selection gives the search box back", () => {
    renderLedger();
    selectRow("Greggs");
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(
      screen.getByPlaceholderText(
        "Search description, note, category or transfer…",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText("1 selected")).toBeNull();
  });

  test("a search in progress survives a selection and comes back intact", () => {
    // The box is reused, not remounted — losing the typed query on a stray
    // row click would be the same silent input loss the debounce guard exists
    // to prevent.
    renderLedger("q=greg");
    expect(
      screen.getByPlaceholderText(
        "Search description, note, category or transfer…",
      ),
    ).toHaveValue("greg");
    selectRow("Greggs");
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(
      screen.getByPlaceholderText(
        "Search description, note, category or transfer…",
      ),
    ).toHaveValue("greg");
  });

  test("categorising on a selected row categorises the whole selection", async () => {
    // Ticking five rows and then picking a category on one of them used to
    // file only that one, leaving the other four ticked and untouched.
    renderLedger();
    selectRow("Greggs");
    selectRow("Tesco");
    await categoriseOnRow("Greggs");

    expect(bulkSetTransactionCategory).toHaveBeenCalledWith({
      transactionIds: ["tx1", "tx2"],
      categoryId: FOOD,
    });
    expect(setTransactionCategory).not.toHaveBeenCalled();
    expect(screen.queryByText("2 selected")).toBeNull();
  });

  test("categorising on a row outside the selection touches only that row", async () => {
    renderLedger();
    selectRow("Greggs");
    await categoriseOnRow("Tesco");

    expect(setTransactionCategory).toHaveBeenCalledWith({
      transactionId: "tx2",
      categoryId: FOOD,
    });
    expect(bulkSetTransactionCategory).not.toHaveBeenCalled();
    expect(screen.getByText("1 selected")).toBeInTheDocument();
  });
});

// The Show strip's pills are the drawer's own params, not copies of them. If
// one drifted, a user could see it pressed over an unfiltered ledger.
describe("Show strip", () => {
  const strip = () => screen.getByRole("group", { name: "Show" });
  const pill = (name: RegExp) => within(strip()).getByRole("button", { name });

  test("offers Uncategorised, To approve and Possible transfers with their counts, then Details", () => {
    renderLedger();
    const pills = within(strip()).getAllByRole("button");
    expect(pills.map((p) => p.textContent)).toEqual([
      "Uncategorised12",
      "To approve15",
      "Possible transfers2",
      // A view switch, not a filter: it narrows nothing, so it counts nothing.
      "Details",
    ]);
    expect(pills.map((p) => p.getAttribute("aria-label"))).toEqual([
      "Uncategorised, 12",
      "To approve, 15",
      "Possible transfers, 2",
      null,
    ]);
    for (const p of pills) expect(p).toHaveAttribute("aria-pressed", "false");
  });

  test("the visible count matches the name, grouped", () => {
    renderLedger("", { toCheck: 1234 });
    const p = pill(/^To approve/);
    expect(p).toHaveAccessibleName("To approve, 1,234");
    expect(p).toHaveTextContent("1,234");
  });

  test.each([
    [/^Uncategorised/, "uncat=1"],
    [/^To approve/, "check=1"],
    [/^Possible transfers/, "pairs=1"],
  ])("pressing %s sets %s from page one", (name, param) => {
    renderLedger("page=2");
    fireEvent.click(pill(name));
    expect(replace).toHaveBeenCalledWith(`/transactions?${param}`, {
      scroll: false,
    });
  });

  test("a pill is pressed by its drawer filter, and unpressing clears only it", () => {
    renderLedger(`check=1&acct=${ACCOUNT}&page=2`);
    expect(pill(/^To approve/)).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(pill(/^To approve/));
    expect(replace).toHaveBeenCalledWith(`/transactions?acct=${ACCOUNT}`, {
      scroll: false,
    });
  });

  // A stray ?hidden=1 (hand-edited, or an old link) used to survive the
  // press, so the pill opened the hidden pairs while its count promised the
  // pairs to review.
  test("pressing Possible transfers opens the pairs to review, even over a stray hidden param", () => {
    renderLedger("hidden=1");
    fireEvent.click(pill(/^Possible transfers/));
    expect(replace).toHaveBeenCalledWith("/transactions?pairs=1", {
      scroll: false,
    });
  });

  test("Uncategorised stays at zero, so the strip does not jump", () => {
    renderLedger("", { uncategorized: 0 });
    expect(pill(/^Uncategorised/)).toHaveAccessibleName("Uncategorised, 0");
  });

  test("with transfers off there is no Possible transfers pill", () => {
    renderLedger("", { possibleTransfers: null });
    expect(
      within(strip()).queryByRole("button", { name: /^Possible transfers/ }),
    ).toBeNull();
  });

  // Hidden, not removed: the strip keeps its height so the table holds still.
  test("steps aside while rows are selected, keeping its place", () => {
    renderLedger();
    selectRow("Greggs");
    expect(screen.queryByRole("group", { name: "Show" })).toBeNull();
    const strip = screen.getByLabelText("Show");
    // inert takes the pills out of the tab order and the pointer's reach;
    // aria-hidden takes them out of the accessibility tree.
    expect(strip).toHaveAttribute("inert");
    expect(strip).toHaveAttribute("aria-hidden", "true");
  });

  // If wrong, selecting a row hides the only control that turns every open
  // card off again.
  test("stays while Details is on, as it does for a lit filter", () => {
    renderLedger("details=1");
    selectRow("Greggs");
    const strip = screen.getByRole("group", { name: "Show" });
    expect(strip).not.toHaveAttribute("inert");
  });

  test("comes back when the selection clears", () => {
    renderLedger();
    selectRow("Greggs");
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    const strip = screen.getByRole("group", { name: "Show" });
    expect(strip).not.toHaveAttribute("inert");
  });
});
