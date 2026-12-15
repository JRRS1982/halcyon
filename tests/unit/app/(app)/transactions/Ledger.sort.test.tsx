// Sorting by a column head: a click sorts by it, newest or largest first, a
// second click reverses it, and the default order (date, newest first) keeps
// a clean URL. If this breaks, a user cannot turn the ledger's order round,
// or a shared link carries a sort nobody chose.

import { fireEvent, render, screen } from "@testing-library/react";
import { ThemeProvider } from "styled-components";
import { Ledger } from "@/app/(app)/transactions/Ledger";
import { theme } from "@/lib/theme";
import { parseLedgerUrl } from "@/lib/transactions/ledgerUrl";

const replace = jest.fn();
let currentParams = new URLSearchParams();

jest.mock("next/navigation", () => ({
  useRouter: () => ({ push: jest.fn(), refresh: jest.fn(), replace }),
  useSearchParams: () => currentParams,
}));

jest.mock("@/app/(app)/transactions/actions", () => ({}));

const renderLedger = (search: string) => {
  currentParams = new URLSearchParams(search);
  const query = parseLedgerUrl(Object.fromEntries(currentParams.entries()));
  return render(
    <ThemeProvider theme={theme}>
      <Ledger
        quickFilterCounts={{
          uncategorized: 0,
          toCheck: 0,
          possibleTransfers: null,
        }}
        page={{
          items: [
            {
              id: "tx1",
              date: "2026-11-28",
              amount: -12.5,
              description: "Tesco",
              categoryId: null,
              transferAccountId: null,
              isCategoryConfirmed: true,
              isCategorySuggestedByAi: false,
              accountId: "acct",
              accountName: "Current",
              note: null,
              extra: null,
            },
          ],
          total: 1,
          pairs: null,
        }}
        query={query}
        categories={[]}
        transferAccounts={[]}
        transfersEnabled={true}
      />
    </ThemeProvider>,
  );
};

const clickHead = (name: RegExp) =>
  fireEvent.click(screen.getByRole("columnheader", { name }));

const lastReplaced = () => replace.mock.calls.at(-1)?.[0];

beforeEach(() => {
  replace.mockClear();
});

test("a column head sorts by that column, from the top", () => {
  renderLedger("page=3");

  clickHead(/^Amount/);

  // Largest first is the default direction, so the URL names only the column.
  expect(lastReplaced()).toBe("/transactions?sort=amount");
});

test("a second click on the sorted column reverses it", () => {
  renderLedger("sort=amount&dir=desc");

  clickHead(/^Amount/);

  expect(lastReplaced()).toBe("/transactions?sort=amount&dir=asc");
});

test("going back to newest first leaves no sort in the URL", () => {
  renderLedger("sort=date&dir=asc&q=tesco");

  clickHead(/^Date/);

  expect(lastReplaced()).toBe("/transactions?q=tesco");
});
