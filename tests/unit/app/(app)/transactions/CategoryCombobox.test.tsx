import { fireEvent, render, screen } from "@testing-library/react";
import { ThemeProvider } from "styled-components";
import { CategoryCombobox } from "@/app/(app)/transactions/CategoryCombobox";
import { theme } from "@/lib/theme";

// Deliberately unsorted so the alphabetical-within-group ordering is asserted,
// not inherited from the fixture.
const categories = [
  { id: "c2", label: "Rent", type: "EXPENSE" as const, section: "Fixed" },
  {
    id: "c1",
    label: "Groceries",
    type: "EXPENSE" as const,
    section: "Variable",
  },
  { id: "c3", label: "Salary", type: "INCOME" as const, section: "Pay" },
];

const accounts = [
  { id: "a2", name: "Savings", kind: "ASSET" as const },
  { id: "a1", name: "Current", kind: "ASSET" as const },
];

const renderit = (overrides: Record<string, unknown> = {}) => {
  const onSelect = jest.fn();
  const onTransfer = jest.fn();
  render(
    <ThemeProvider theme={theme}>
      <CategoryCombobox
        categories={categories}
        transferAccounts={accounts}
        value={null}
        transferAccountId={null}
        ownAccountId="a1"
        defaultType="EXPENSE"
        transfersEnabled={false}
        subject="TESCO STORES"
        onSelect={onSelect}
        onCreate={jest.fn()}
        onTransfer={onTransfer}
        onCreateAccount={jest.fn()}
        {...overrides}
      />
    </ThemeProvider>,
  );
  return { onSelect, onTransfer };
};

const openPopup = () => {
  fireEvent.click(screen.getByRole("button", { name: /uncategorised/i }));
  return screen.getByRole("combobox");
};

describe("CategoryCombobox popover placement", () => {
  const mockWrapRect = (left: number, right: number) => {
    jest
      .spyOn(HTMLDivElement.prototype, "getBoundingClientRect")
      .mockReturnValue({
        left,
        right,
        top: 0,
        bottom: 0,
        width: right - left,
        height: 0,
        x: left,
        y: 0,
        toJSON: () => ({}),
      } as DOMRect);
  };

  afterEach(() => jest.restoreAllMocks());

  test("anchors left when there is room to the right", () => {
    // jsdom viewport is 1024px wide; a trigger at x=100 fits a 280px popover.
    mockWrapRect(100, 300);
    renderit();
    openPopup();
    expect(screen.getByTestId("combobox-popover")).toHaveAttribute(
      "data-align",
      "left",
    );
  });

  test("anchors right when left-anchoring would overflow the viewport", () => {
    // Trigger near the right edge: 100 + 280 > 1024 fails, so use a phone-ish
    // position — right edge at 1010, left at 810; 810 + 280 > 1024 - 12.
    mockWrapRect(810, 1010);
    renderit();
    openPopup();
    expect(screen.getByTestId("combobox-popover")).toHaveAttribute(
      "data-align",
      "right",
    );
  });
});

// The highlighted option is the one the search box points at.
const expectHighlighted = (name: RegExp) => {
  const option = screen.getByRole("option", { name });
  expect(screen.getByRole("combobox")).toHaveAttribute(
    "aria-activedescendant",
    option.id,
  );
};

describe("CategoryCombobox list", () => {
  test("a spending row lists expenses by section, then moves, then income", () => {
    renderit({ transfersEnabled: true });
    openPopup();

    const options = screen.getAllByRole("option").map((o) => o.textContent);
    expect(options).toEqual(["Rent", "Groceries", "Savings", "Salary"]);
    expect(
      screen.getByRole("group", { name: "Move to an account" }),
    ).toBeInTheDocument();
  });

  test("a money-in row lists income first and moves from an account", () => {
    renderit({ transfersEnabled: true, defaultType: "INCOME" });
    openPopup();

    const options = screen.getAllByRole("option").map((o) => o.textContent);
    expect(options).toEqual(["Salary", "Savings", "Rent", "Groceries"]);
    expect(
      screen.getByRole("group", { name: "Move from an account" }),
    ).toBeInTheDocument();
  });

  test("leads with the suggestion, saying when the merchant was last filed there", () => {
    renderit({
      suggestion: { categoryId: "c1", lastFiled: "2025-10-28" },
      recentIds: ["c2"],
    });
    openPopup();

    expect(screen.getAllByRole("option")[0]).toHaveTextContent(
      "GroceriesFiled here last time (28 Oct 2025)",
    );
    expect(screen.getByRole("group", { name: "Recent" })).toHaveTextContent(
      "Rent",
    );
  });

  test("transfer group excludes the transaction's own account", () => {
    renderit({ transfersEnabled: true });
    openPopup();
    expect(
      screen.queryByRole("option", { name: /current/i }),
    ).not.toBeInTheDocument();
  });

  test("no transfer group when transfers are disabled", () => {
    renderit();
    openPopup();
    expect(
      screen.queryByRole("option", { name: /savings/i }),
    ).not.toBeInTheDocument();
  });

  test("liability accounts appear under Debt payments, assets under Move", () => {
    renderit({
      transfersEnabled: true,
      transferAccounts: [
        { id: "vg1", name: "Vanguard ISA", kind: "ASSET" as const },
        {
          id: "mtg1",
          name: "Mortgage",
          kind: "LIABILITY" as const,
          canImportTransactions: false,
        },
      ],
    });
    openPopup();

    expect(
      screen.getByRole("group", { name: "Move to an account" }),
    ).toHaveTextContent("Vanguard ISA");
    expect(
      screen.getByRole("group", { name: "Debt payments" }),
    ).toHaveTextContent("Mortgage");
  });

  test("typing lists plain matches with their section", () => {
    renderit({ transfersEnabled: true, recentIds: ["c2"] });
    const input = openPopup();

    fireEvent.change(input, { target: { value: "sa" } });
    expect(screen.getByRole("option", { name: /salary/i })).toHaveTextContent(
      "SalaryPay",
    );
    expect(
      screen.getByRole("option", { name: /savings/i }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("option", { name: /rent/i }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText("Recent")).not.toBeInTheDocument();
  });
});

describe("CategoryCombobox state for assistive tech", () => {
  test("the trigger says it opens a listbox and whether it is open", () => {
    renderit();
    const trigger = screen.getByRole("button", { name: /uncategorised/i });
    expect(trigger).toHaveAttribute("aria-haspopup", "listbox");
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(trigger);
    expect(trigger).toHaveAttribute("aria-expanded", "true");
  });

  test("the current category is ticked and selected, and nothing else", () => {
    renderit({ value: "c1" });
    fireEvent.click(screen.getByRole("button", { name: /groceries/i }));

    const selected = screen
      .getAllByRole("option")
      .filter((o) => o.getAttribute("aria-selected") === "true");
    expect(selected).toHaveLength(1);
    expect(selected[0]).toHaveTextContent("✓Groceries");
  });
});

describe("CategoryCombobox create", () => {
  test("offers one Create row, last, while no category has exactly that name", () => {
    renderit({
      categories: [
        {
          id: "gas",
          label: "Gas & electric",
          type: "EXPENSE" as const,
          section: "Fixed",
        },
      ],
    });
    const input = openPopup();

    fireEvent.change(input, { target: { value: "Gas" } });
    const options = screen.getAllByRole("option");
    expect(options.map((o) => o.textContent)).toEqual([
      "Gas & electricFixed",
      "＋ Create “Gas”…",
    ]);

    fireEvent.change(input, { target: { value: "gas & ELECTRIC" } });
    expect(
      screen.queryByRole("option", { name: /create/i }),
    ).not.toBeInTheDocument();
  });

  test("ArrowDown reaches the Create row after the matches", () => {
    const { onSelect } = renderit({
      categories: [
        {
          id: "gas",
          label: "Gas & electric",
          type: "EXPENSE" as const,
          section: "Fixed",
        },
      ],
    });
    const input = openPopup();
    fireEvent.change(input, { target: { value: "Gas" } });

    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "ArrowDown" });
    expectHighlighted(/create/i);
    fireEvent.keyDown(input, { key: "Enter" });

    expect(onSelect).not.toHaveBeenCalled();
    expect(
      screen.getByRole("button", { name: "Spending category" }),
    ).toHaveFocus();
  });

  test("Enter on a new name beside a partial match asks what to create, filing nothing", () => {
    const { onSelect } = renderit({
      categories: [
        {
          id: "gas",
          label: "Gas & electric",
          type: "EXPENSE" as const,
          section: "Fixed",
        },
      ],
    });
    const input = openPopup();

    fireEvent.change(input, { target: { value: "Gas" } });
    fireEvent.keyDown(input, { key: "Enter" });

    expect(onSelect).not.toHaveBeenCalled();
    expect(
      screen.getByRole("button", { name: "Spending category" }),
    ).toHaveFocus();
  });

  test("Account is not offered for a name an account already has", () => {
    renderit({ transfersEnabled: true });
    const input = openPopup();
    fireEvent.change(input, { target: { value: "savings" } });
    fireEvent.click(screen.getByRole("option", { name: /create/i }));
    expect(
      screen.queryByRole("button", { name: "Account" }),
    ).not.toBeInTheDocument();
  });

  test.each([
    [
      "Spending category",
      { label: "Pets", type: "EXPENSE", section: "VARIABLE" },
    ],
    ["Income category", { label: "Pets", type: "INCOME", section: "OTHER" }],
  ])("choosing %s creates that category", (choice, expected) => {
    const onCreate = jest.fn();
    renderit({ onCreate });
    const input = openPopup();
    fireEvent.change(input, { target: { value: " Pets " } });
    fireEvent.click(screen.getByRole("option", { name: /create/i }));

    fireEvent.click(screen.getByRole("button", { name: choice }));

    expect(onCreate).toHaveBeenCalledWith(expected);
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
  });

  test("choosing Account creates a transfer account, offered only with transfers on", () => {
    const onCreateAccount = jest.fn();
    renderit({ onCreateAccount, transfersEnabled: true });
    const input = openPopup();
    fireEvent.change(input, { target: { value: "Pets" } });
    fireEvent.keyDown(input, { key: "Enter" });

    expect(
      screen.getByRole("button", { name: "Spending category" }),
    ).toHaveFocus();
    fireEvent.click(screen.getByRole("button", { name: "Account" }));
    expect(onCreateAccount).toHaveBeenCalledWith("Pets");
  });

  test("Escape from the choice closes the picker and returns focus", () => {
    renderit();
    const input = openPopup();
    fireEvent.change(input, { target: { value: "Pets" } });
    fireEvent.keyDown(input, { key: "Enter" });

    fireEvent.keyDown(
      screen.getByRole("button", { name: "Spending category" }),
      { key: "Escape" },
    );

    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /uncategorised/i }),
    ).toHaveFocus();
  });

  test("no Account choice when transfers are off", () => {
    renderit();
    const input = openPopup();
    fireEvent.change(input, { target: { value: "Pets" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(
      screen.queryByRole("button", { name: "Account" }),
    ).not.toBeInTheDocument();
  });
});

describe("CategoryCombobox keyboard navigation", () => {
  test("ArrowDown moves through the grouped list in order and wraps", () => {
    renderit();
    const input = openPopup();

    fireEvent.keyDown(input, { key: "ArrowDown" });
    expectHighlighted(/rent/i);
    fireEvent.keyDown(input, { key: "ArrowDown" });
    expectHighlighted(/groceries/i);
    fireEvent.keyDown(input, { key: "ArrowDown" });
    expectHighlighted(/salary/i);
    fireEvent.keyDown(input, { key: "ArrowDown" });
    expectHighlighted(/rent/i);
  });

  test("ArrowUp from no selection jumps to the last option", () => {
    renderit({ transfersEnabled: true });
    const input = openPopup();
    fireEvent.keyDown(input, { key: "ArrowUp" });
    expectHighlighted(/salary/i);
  });

  test("Enter commits the highlighted category and closes the popup", () => {
    const { onSelect } = renderit();
    const input = openPopup();

    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "Enter" });

    expect(onSelect).toHaveBeenCalledWith("c1");
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
  });

  test("Enter on a name two sections share waits for the user to pick one", () => {
    const { onSelect } = renderit({
      categories: [
        ...categories,
        { id: "i1", label: "Insurance", type: "EXPENSE", section: "Fixed" },
        { id: "i2", label: "Insurance", type: "EXPENSE", section: "Variable" },
      ],
    });
    const input = openPopup();
    fireEvent.change(input, { target: { value: "insurance" } });

    fireEvent.keyDown(input, { key: "Enter" });
    expect(onSelect).not.toHaveBeenCalled();

    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onSelect).toHaveBeenCalledWith("i2");
  });

  test("Enter on a highlighted account commits the transfer", () => {
    const { onTransfer } = renderit({ transfersEnabled: true });
    const input = openPopup();

    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "Enter" });

    expect(onTransfer).toHaveBeenCalledWith("a2");
  });

  test("Enter on a suggestion listed twice runs the highlighted one once", () => {
    const { onSelect } = renderit({
      suggestion: { categoryId: "c1", lastFiled: "2026-10-28" },
    });
    const input = openPopup();

    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "Enter" });

    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledWith("c1");
  });

  test("Enter with a category's exact name and no highlight files under it", () => {
    const { onSelect } = renderit();
    const input = openPopup();

    fireEvent.change(input, { target: { value: "SALARY " } });
    fireEvent.keyDown(input, { key: "Enter" });

    expect(onSelect).toHaveBeenCalledWith("c3");
  });

  test("Enter with an account's exact name and no highlight commits the transfer", () => {
    const { onTransfer } = renderit({ transfersEnabled: true });
    const input = openPopup();

    fireEvent.change(input, { target: { value: "savings" } });
    fireEvent.keyDown(input, { key: "Enter" });

    expect(onTransfer).toHaveBeenCalledWith("a2");
  });

  test("Enter with no query and no highlight just closes", () => {
    const { onSelect } = renderit();
    const input = openPopup();

    fireEvent.keyDown(input, { key: "Enter" });

    expect(onSelect).not.toHaveBeenCalled();
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
  });

  test("typing narrows matches and the highlight resets", () => {
    renderit();
    const input = openPopup();

    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.change(input, { target: { value: "gro" } });

    expect(input).not.toHaveAttribute("aria-activedescendant");
    expect(
      screen.queryByRole("option", { name: /rent/i }),
    ).not.toBeInTheDocument();
  });

  test("the clear option leads when a value is set", () => {
    const { onSelect } = renderit({ value: "c1" });
    fireEvent.click(screen.getByRole("button", { name: /groceries/i }));
    const input = screen.getByRole("combobox");

    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "Enter" });

    expect(onSelect).toHaveBeenCalledWith(null);
  });
});

describe("CategoryCombobox focus", () => {
  test("picking an option returns focus to the trigger", () => {
    renderit();
    openPopup();
    fireEvent.click(screen.getByRole("option", { name: /groceries/i }));
    expect(
      screen.getByRole("button", { name: /uncategorised/i }),
    ).toHaveFocus();
  });

  test("Escape closes without selecting and returns focus to the trigger", () => {
    const { onSelect } = renderit();
    const input = openPopup();

    fireEvent.keyDown(input, { key: "Escape" });

    expect(onSelect).not.toHaveBeenCalled();
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /uncategorised/i }),
    ).toHaveFocus();
  });
});

describe("CategoryCombobox on a phone", () => {
  beforeEach(() => {
    window.matchMedia = jest.fn().mockReturnValue({ matches: true });
  });
  afterEach(() => {
    // jsdom has no matchMedia of its own; leave it as the other tests found it.
    Reflect.deleteProperty(window, "matchMedia");
  });

  test("opens as a panel titled for the row, not a popover", () => {
    renderit({ subject: "TESCO STORES 3021" });
    openPopup();

    expect(
      screen.getByRole("dialog", { name: "Category for TESCO STORES 3021" }),
    ).toBeInTheDocument();
    expect(screen.queryByTestId("combobox-popover")).not.toBeInTheDocument();
  });

  test.each([
    [
      "Cancel",
      () => fireEvent.click(screen.getByRole("button", { name: "Cancel" })),
    ],
    [
      "a tap on the dimmed page",
      () => fireEvent.click(screen.getByTestId("picker-panel-scrim")),
    ],
    [
      "Escape",
      () => fireEvent.keyDown(screen.getByRole("combobox"), { key: "Escape" }),
    ],
  ])("%s closes it and returns focus to the trigger", (_how, dismiss) => {
    const { onSelect } = renderit();
    openPopup();

    dismiss();

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(onSelect).not.toHaveBeenCalled();
    expect(
      screen.getByRole("button", { name: /uncategorised/i }),
    ).toHaveFocus();
  });

  test("losing focus does not close it", () => {
    renderit();
    const input = openPopup();
    fireEvent.blur(input, { relatedTarget: null });
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });
});
