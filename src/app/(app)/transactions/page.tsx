import { isAiConfigured } from "@/lib/ai/client";
import { prisma } from "@/lib/prisma";
import {
  getCurrentUserSettings,
  requireTransactionsEnabled,
} from "@/lib/settings/server";
import { waitingRows } from "@/lib/transactions/aiRun";
import {
  getOrProvisionCategories,
  loadCategoryHistory,
} from "@/lib/transactions/categories";
import {
  countQuickFilters,
  countSuggested,
  countUncategorized,
  getFilterNames,
  getLedgerAccounts,
  getTransactionsPage,
  isLedgerEmpty,
} from "@/lib/transactions/ledger";
import { parseLedgerUrl } from "@/lib/transactions/ledgerUrl";
import { pickerHints } from "@/lib/transactions/memory";
import { PAGE_SIZE, PAIRS_PER_PAGE } from "@/lib/transactions/pagination";
import { TransactionsView } from "./TransactionsView";

// AI suggestions carry on after the import or button press has replied
// (aiActions.ts), and a server action's time limit is its page's. Room for
// one request's 30-second attempt and its retry, with margin.
export const maxDuration = 90;

// Gated route. requireTransactionsEnabled redirects to /sign-in when signed
// out and to /dashboard when the transactions feature is disabled, so a stale
// bookmark or direct URL never exposes the page. The nav link is likewise
// hidden when off — but this server gate is the real boundary.
//
// The ledger query (page / search / filter / sort) lives in the URL, so this
// component renders exactly the requested page of transactions.
export default async function TransactionsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const userId = await requireTransactionsEnabled();
  const {
    transfersEnabled,
    currency,
    numberFormat,
    aiCategorySuggestionsEnabled,
  } = await getCurrentUserSettings();
  const parsed = parseLedgerUrl(await searchParams);
  // Possible transfers are for tagging transfers, so with transfers off the
  // view is gone, as its drawer toggle is — a saved link included.
  const query = transfersEnabled
    ? parsed
    : { ...parsed, possibleTransfers: false, showHiddenPairs: false };

  // Started first so the Show strip can reuse its total for a lit pill.
  const page = getTransactionsPage(userId, {
    offset:
      (query.page - 1) * (query.possibleTransfers ? PAIRS_PER_PAGE : PAGE_SIZE),
    search: query.search,
    onlyUncategorized: query.onlyUncategorized,
    onlyToCheck: query.onlyToCheck,
    sortColumn: query.sortColumn,
    sortDir: query.sortDir,
    from: query.from,
    to: query.to,
    accountId: query.accountId,
    category: query.category,
    amountMin: query.amountMin,
    amountMax: query.amountMax,
    countedIn: query.countedIn,
    possibleTransfers: query.possibleTransfers,
    showHiddenPairs: query.showHiddenPairs,
  });

  const [
    accounts,
    transferAccounts,
    categories,
    ledgerPage,
    isEmpty,
    uncategorizedCount,
    suggestedCount,
    quickFilterCounts,
    filterNames,
    categoryHistory,
  ] = await Promise.all([
    // Importable accounts only — the import target picker and quick-add
    // render from this list. The ledger's own account *filter* does not:
    // it uses the full list below, so it can never fail to name an account
    // that owns rows but has imports switched off.
    prisma.account.findMany({
      where: { userId, deletedAt: null, canImportTransactions: true },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
    // The full account list, unfiltered by canImportTransactions. Transfer
    // targets, resolving a row's transferAccountId to a display name, and
    // the filter drawer's account picker must all include accounts (e.g. a
    // mortgage) that are excluded from import — see CategoryCombobox.
    getLedgerAccounts(userId),
    getOrProvisionCategories(userId),
    page,
    isLedgerEmpty(userId),
    countUncategorized(userId),
    countSuggested(userId),
    countQuickFilters(
      userId,
      query,
      transfersEnabled,
      page.then(({ total }) => total),
    ),
    getFilterNames(userId, query),
    // What the category picker offers first; see pickerHints below.
    loadCategoryHistory(userId),
  ]);

  // Rows on this page the AI is still to fill, shown with waiting dots.
  const aiRun = await waitingRows(
    userId,
    ledgerPage.items.map((tx) => tx.id),
  );

  return (
    <TransactionsView
      accounts={accounts}
      transferAccounts={transferAccounts}
      categories={categories}
      page={ledgerPage}
      query={query}
      isLedgerEmpty={isEmpty}
      uncategorizedCount={uncategorizedCount}
      suggestedCount={suggestedCount}
      quickFilterCounts={quickFilterCounts}
      transfersEnabled={transfersEnabled}
      isAiOn={aiCategorySuggestionsEnabled && isAiConfigured()}
      aiRunId={aiRun.runId}
      aiWaitingIds={aiRun.waitingIds}
      currency={currency}
      numberFormat={numberFormat}
      filterNames={filterNames}
      pickerHints={pickerHints(
        categoryHistory,
        ledgerPage.items.map((tx) => tx.description),
      )}
    />
  );
}
