"use client";

import { useTransition } from "react";
import styled from "styled-components";
import { Button } from "@/components/ui/Button";
import { PageHeader } from "@/components/ui/PageHeader";
import type { NumberFormat } from "@/lib/settings/currency";
import type { FilterLookup } from "@/lib/transactions/activeFilters";
import type { LedgerCategory } from "@/lib/transactions/categories";
import type { LedgerPage } from "@/lib/transactions/ledger";
import type { LedgerUrlQuery } from "@/lib/transactions/ledgerUrl";
import { importLimitHint } from "@/lib/transactions/limits";
import type { PickerHints } from "@/lib/transactions/picker";
import type { QuickFilterCounts } from "@/lib/transactions/quickFilters";
import { AiSuggestButton } from "./AiSuggestButton";
import { setCategoryApproval } from "./actions";
import { ImportPanel } from "./ImportPanel";
import { Ledger } from "./Ledger";
import { QuickAdd } from "./QuickAdd";
import { ReverseImport } from "./ReverseImport";
import { useAiRun } from "./useAiRun";

type Account = { id: string; name: string };
type TransferAccount = {
  id: string;
  name: string;
  kind: "ASSET" | "LIABILITY";
};

const Shell = styled.main`
  max-width: 1240px;
  margin: 0 auto;
  padding: ${({ theme }) => theme.spacing["3xl"]}
    ${({ theme }) => theme.spacing["2xl"]} ${({ theme }) => theme.spacing["5xl"]};
  /* DESIGN.md → Layout → Grid & Container: gutters drop to 16px on mobile. */
  @media (max-width: 767px) {
    padding-left: ${({ theme }) => theme.spacing.lg};
    padding-right: ${({ theme }) => theme.spacing.lg};
  }
`;

// The ways in, as the page's own actions beside the title: a statement first,
// the usual way, then adding one by hand, then the quiet undo, with what an
// import accepts said under the line. Right-aligned under the title's edge on
// a desktop; on a phone the header stacks, so the line drops under the lead,
// left-aligned. The DOM order is the visual order everywhere, so tab order
// matches what is seen.
const AddActions = styled.div`
  display: grid;
  justify-items: end;
  gap: ${({ theme }) => theme.spacing.sm};
  @media (max-width: 767px) {
    justify-items: start;
  }
`;

// Where the line cannot hold all three, Undo import wraps to its own line
// rather than squeezing the buttons.
const ActionLine = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: ${({ theme }) => theme.spacing.sm};
  @media (max-width: 767px) {
    justify-content: flex-start;
  }
`;

// What an import accepts, said once under the line.
const ImportHint = styled.p`
  margin: 0;
  font-size: 13px;
  color: ${({ theme }) => theme.colors.dim};
`;

const plural = (n: number, one: string, many: string) =>
  `${n.toLocaleString("en-GB")} ${n === 1 ? one : many}`;

// What the ledger needs from you, said first: rows with no category are left
// out of the budget, and pencilled ones are the import's guess until ticked.
// With no transactions at all there is nothing to approve yet, so it says how
// to start instead.
const headlineFor = (toCheck: number, isLedgerEmpty: boolean) => {
  if (isLedgerEmpty) return "Import your first statement";
  return toCheck === 0
    ? "Every transaction is approved"
    : `${plural(toCheck, "transaction", "transactions")} to approve`;
};

const standfirstFor = (
  uncategorized: number,
  suggested: number,
  isLedgerEmpty: boolean,
) => {
  if (isLedgerEmpty) {
    return "Each transaction you bring in fills in your budget's actuals. You can also add one by hand.";
  }
  if (uncategorized === 0 && suggested === 0) {
    return "Your budget's actuals are complete. Import your next statement when it arrives, or add a transaction by hand.";
  }
  const parts = [
    suggested > 0 &&
      `${plural(suggested, "was", "were")} filed from your history and ${suggested === 1 ? "is" : "are"} shown in pencil: approve ${suggested === 1 ? "it" : "them"} if right, or pick another category.`,
    uncategorized > 0 &&
      `${plural(uncategorized, "has", "have")} no category yet, so ${uncategorized === 1 ? "it is" : "they are"} left out of your budget.`,
  ].filter(Boolean);
  return parts.join(" ");
};

export function TransactionsView({
  accounts,
  transferAccounts,
  categories,
  page,
  query,
  isLedgerEmpty,
  uncategorizedCount,
  suggestedCount,
  quickFilterCounts,
  transfersEnabled,
  isAiOn = false,
  aiRunId = null,
  aiWaitingIds = [],
  currency,
  numberFormat,
  filterNames,
  pickerHints,
}: {
  // Importable accounts only (canImportTransactions: true) — the import
  // target picker, quick-add, and the ledger's account filter render from
  // this list.
  accounts: Account[];
  // The full, unfiltered account list — transfer targets and the ledger's
  // display-name resolution for transferAccountId are not gated by
  // canImportTransactions.
  transferAccounts: TransferAccount[];
  categories: LedgerCategory[];
  page: LedgerPage;
  query: LedgerUrlQuery;
  /** The user has no transactions at all, whatever this page is filtered to. */
  isLedgerEmpty: boolean;
  uncategorizedCount: number;
  // Categories an import suggested that the user has not ticked yet.
  suggestedCount: number;
  /** The Show strip's pills, counted over the user's whole ledger. */
  quickFilterCounts: QuickFilterCounts;
  transfersEnabled: boolean;
  /** AI suggestions switched on by the user, with a key on the server. */
  isAiOn?: boolean;
  /** The user's AI run still going, if any. */
  aiRunId?: string | null;
  /** Rows on this page that run is still to fill. */
  aiWaitingIds?: string[];
  currency: string;
  numberFormat: NumberFormat;
  filterNames?: FilterLookup;
  pickerHints?: PickerHints;
}) {
  const [isApproving, startApproving] = useTransition();
  const aiRun = useAiRun(aiRunId);
  const toCheck = uncategorizedCount + suggestedCount;
  // Approving is reviewing, not adding, so it sits with the ledger's search
  // rather than with the import buttons.
  const approveAll =
    suggestedCount > 0 ? (
      <Button
        type="button"
        disabled={isApproving}
        onClick={() =>
          startApproving(async () => {
            await setCategoryApproval({ approved: true });
          })
        }
      >
        {isApproving
          ? "Approving…"
          : `Approve all ${suggestedCount.toLocaleString("en-GB")} suggested`}
      </Button>
    ) : null;
  // Asking the AI is reviewing too, so it sits beside Approve all.
  const reviewActions = isAiOn ? (
    <>
      <AiSuggestButton run={aiRun} hasUncategorised={uncategorizedCount > 0} />
      {approveAll}
    </>
  ) : (
    approveAll
  );
  return (
    <Shell>
      <PageHeader
        eyebrow="Transactions · money in & out"
        title={headlineFor(toCheck, isLedgerEmpty)}
        lead={standfirstFor(uncategorizedCount, suggestedCount, isLedgerEmpty)}
        actions={
          <AddActions role="group" aria-label="Add transactions">
            <ActionLine>
              <ImportPanel
                accounts={accounts}
                currency={currency}
                numberFormat={numberFormat}
                onImported={isAiOn ? aiRun.start : undefined}
              />
              <QuickAdd accounts={accounts} categories={categories} />
              <ReverseImport />
            </ActionLine>
            <ImportHint>{importLimitHint}</ImportHint>
          </AddActions>
        }
      />
      <Ledger
        page={page}
        query={query}
        categories={categories}
        transferAccounts={transferAccounts}
        transfersEnabled={transfersEnabled}
        currency={currency}
        numberFormat={numberFormat}
        reviewAction={reviewActions}
        aiWaitingIds={aiWaitingIds}
        filterNames={filterNames}
        pickerHints={pickerHints}
        quickFilterCounts={quickFilterCounts}
      />
    </Shell>
  );
}
