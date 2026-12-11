// If this is wrong, a user approves an AI guess believing it came from their
// own history, or cannot tell a row the AI is still working on from one it
// left for them.
import { fireEvent, render, screen, within } from "@testing-library/react";
import { ThemeProvider } from "styled-components";
import { Ledger } from "@/app/(app)/transactions/Ledger";
import { theme } from "@/lib/theme";
import { parseLedgerSearchParams } from "@/lib/transactions/pagination";

jest.mock("next/navigation", () => ({
  useRouter: () => ({
    push: jest.fn(),
    refresh: jest.fn(),
    replace: jest.fn(),
  }),
  useSearchParams: () => new URLSearchParams(),
}));
jest.mock("@/app/(app)/transactions/actions", () => ({}));

const tx = (
  id: string,
  description: string,
  isAi: boolean,
  categoryId: string | null = "fuel",
) => ({
  id,
  date: "2026-11-20",
  amount: -40,
  description,
  categoryId,
  transferAccountId: null,
  isCategoryConfirmed: false,
  isCategorySuggestedByAi: isAi,
  accountId: "acc",
  accountName: "Current",
  note: null,
  extra: null,
});

const renderLedger = () =>
  render(
    <ThemeProvider theme={theme}>
      <Ledger
        quickFilterCounts={{
          uncategorized: 0,
          toCheck: 2,
          possibleTransfers: null,
        }}
        page={{
          items: [
            tx("t1", "SHELL GARAGE", true),
            tx("t2", "BP GARAGE", false),
            tx("t3", "GREGGS", false, null),
            tx("t4", "UNKNOWN LTD", false, null),
          ],
          total: 4,
          pairs: null,
        }}
        query={parseLedgerSearchParams({})}
        categories={[
          { id: "fuel", label: "Fuel", type: "EXPENSE", section: "Variable" },
        ]}
        transferAccounts={[]}
        transfersEnabled={false}
        pickerHints={{ suggestions: {}, recentIds: [] }}
        aiWaitingIds={["t1", "t3"]}
      />
    </ThemeProvider>,
  );

const rowOf = (description: string) =>
  screen.getByRole("row", { name: new RegExp(description) });

describe("Ledger AI suggestions", () => {
  test("shows the AI still working only on empty rows the run is waiting on", () => {
    renderLedger();

    expect(
      within(rowOf("GREGGS")).getByText("Suggesting a category"),
    ).toBeInTheDocument();
    for (const other of ["SHELL GARAGE", "UNKNOWN LTD"]) {
      expect(
        within(rowOf(other)).queryByText("Suggesting a category"),
      ).not.toBeInTheDocument();
    }
  });

  test("the approve button says the suggestion is the AI's", () => {
    renderLedger();

    expect(
      within(rowOf("SHELL GARAGE")).getByRole("button", { name: /Approve/ }),
    ).toHaveAttribute("title", "Suggested by AI. Approve it if it's right.");
  });

  test("the picker shows the AI's category as Suggested by AI", () => {
    renderLedger();
    const picker = within(rowOf("SHELL GARAGE"))
      .getAllByRole("button")
      .find((b) => b.getAttribute("aria-haspopup") === "listbox");
    if (!picker) throw new Error("no picker");
    fireEvent.click(picker);

    expect(screen.getByRole("group", { name: "Suggested" })).toHaveTextContent(
      "Suggested by AI",
    );
  });
});
