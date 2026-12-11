// If this is wrong, the category picker offers a row its own category back as
// a "suggestion", dated by that row itself, instead of offering the merchant's
// history to rows that still need a category.
import { fireEvent, render, screen, within } from "@testing-library/react";
import { ThemeProvider } from "styled-components";
import { Ledger } from "@/app/(app)/transactions/Ledger";
import { theme } from "@/lib/theme";
import { parseLedgerSearchParams } from "@/lib/transactions/pagination";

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
jest.mock("@/app/(app)/transactions/actions", () => ({}));

const tx = (id: string, description: string, categoryId: string | null) => ({
  id,
  date: "2026-11-20",
  amount: -40,
  description,
  categoryId,
  transferAccountId: null,
  isCategoryConfirmed: categoryId === null,
  isCategorySuggestedByAi: false,
  accountId: "acc",
  accountName: "Current",
  note: null,
  extra: null,
});

const renderLedger = () =>
  render(
    <ThemeProvider theme={theme}>
      <Ledger
        quickFilterCounts={NO_QUICK_COUNTS}
        page={{
          items: [
            tx("t1", "SHELL GARAGE 91", "fuel"),
            tx("t2", "SHELL GARAGE 92", null),
          ],
          total: 2,
          pairs: null,
        }}
        query={parseLedgerSearchParams({})}
        categories={[
          { id: "fuel", label: "Fuel", type: "EXPENSE", section: "Variable" },
        ]}
        transferAccounts={[]}
        transfersEnabled={false}
        pickerHints={{
          suggestions: {
            "shell garage": { categoryId: "fuel", lastFiled: "2026-11-20" },
          },
          recentIds: [],
        }}
      />
    </ThemeProvider>,
  );

const openPickerFor = (description: string) => {
  const row = screen.getByRole("row", { name: new RegExp(description) });
  const picker = within(row)
    .getAllByRole("button")
    .find((b) => b.getAttribute("aria-haspopup") === "listbox");
  if (!picker) throw new Error(`no category picker on ${description}`);
  fireEvent.click(picker);
};

describe("Ledger picker suggestions", () => {
  test("a row with no category is offered its merchant's last category", () => {
    renderLedger();
    openPickerFor("SHELL GARAGE 92");
    expect(screen.getByRole("group", { name: "Suggested" })).toHaveTextContent(
      "Fuel",
    );
  });

  test("a row already filed is not offered its own filing back", () => {
    renderLedger();
    openPickerFor("SHELL GARAGE 91");
    expect(
      screen.queryByRole("group", { name: "Suggested" }),
    ).not.toBeInTheDocument();
  });
});
