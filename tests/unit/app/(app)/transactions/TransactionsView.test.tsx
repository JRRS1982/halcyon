import { render, screen } from "@testing-library/react";
import { ThemeProvider } from "styled-components";
import { TransactionsView } from "@/app/(app)/transactions/TransactionsView";
import { theme } from "@/lib/theme";
import { parseLedgerUrl } from "@/lib/transactions/ledgerUrl";

jest.mock("next/navigation", () => ({
  useRouter: () => ({
    push: jest.fn(),
    refresh: jest.fn(),
    replace: jest.fn(),
  }),
  useSearchParams: () => new URLSearchParams(),
}));
jest.mock("@/app/(app)/transactions/actions", () => ({}));
jest.mock("@/app/(app)/transactions/aiActions", () => ({}));

const renderView = (counts: {
  isLedgerEmpty: boolean;
  uncategorizedCount?: number;
  suggestedCount?: number;
}) =>
  render(
    <ThemeProvider theme={theme}>
      <TransactionsView
        accounts={[]}
        transferAccounts={[]}
        categories={[]}
        page={{ items: [], total: 0, pairs: null }}
        query={parseLedgerUrl({})}
        uncategorizedCount={0}
        suggestedCount={0}
        quickFilterCounts={{
          uncategorized: 0,
          toCheck: 0,
          possibleTransfers: null,
        }}
        transfersEnabled={false}
        currency="GBP"
        numberFormat="COMMA_0"
        {...counts}
      />
    </ThemeProvider>,
  );

const headline = () => screen.getByRole("heading", { level: 1 }).textContent;

describe("the transactions page's first message", () => {
  // The harm: someone who has never added a transaction was told every
  // transaction is approved and their budget's actuals are complete.
  test("tells a user with no transactions how to start", () => {
    renderView({ isLedgerEmpty: true });

    expect(headline()).toBe("Import your first statement");
    expect(
      screen.getByText(
        "Each transaction you bring in fills in your budget's actuals. You can also add one by hand.",
      ),
    ).toBeVisible();
    expect(screen.queryByText(/actuals are complete/)).not.toBeInTheDocument();
  });

  // The page shown here holds no rows, as a search with no matches would:
  // what is on the page does not decide the message.
  test("keeps the all-approved message for a user who has transactions", () => {
    renderView({ isLedgerEmpty: false });

    expect(headline()).toBe("Every transaction is approved");
    expect(
      screen.getByText(/^Your budget's actuals are complete\./),
    ).toBeVisible();
  });

  test("still counts what is left to approve", () => {
    renderView({
      isLedgerEmpty: false,
      uncategorizedCount: 2,
      suggestedCount: 1,
    });

    expect(headline()).toBe("3 transactions to approve");
  });
});
