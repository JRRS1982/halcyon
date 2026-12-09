import { isAiConfigured } from "@/lib/ai/client";
import { prisma } from "@/lib/prisma";
import {
  getCurrentUserSettings,
  requireTransactionsEnabled,
} from "@/lib/settings/server";
import { pickerHints } from "@/lib/transactions/memory";
import {
  PAGE_SIZE,
  PAIRS_PER_PAGE,
  parseLedgerSearchParams,
} from "@/lib/transactions/pagination";
import {
  countPossibleTransfers,
  countSuggested,
  countToApprove,
  countUncategorized,
  getFilterNames,
  getLedgerAccounts,
  getOrProvisionCategories,
  getTransactionsPage,
  loadCategoryHistory,
} from "@/lib/transactions/server";
import { TransactionsView } from "./TransactionsView";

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
  const parsed = parseLedgerSearchParams(await searchParams);
  // Possible transfers are for tagging transfers, so with transfers off the
  // view is gone, as its drawer toggle is — a saved link included.
  const query = transfersEnabled
    ? parsed
    : { ...parsed, possibleTransfers: false, showHiddenPairs: false };

  const [
    accounts,
    transferAccounts,
    categories,
    page,
    uncategorizedCount,
    suggestedCount,
    toApproveCount,
    possibleTransfersCount,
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
    getTransactionsPage(userId, {
      offset:
        (query.page - 1) *
        (query.possibleTransfers ? PAIRS_PER_PAGE : PAGE_SIZE),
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
    }),
    countUncategorized(userId),
    countSuggested(userId),
    countToApprove(userId),
    // No pairs to count with transfers off: the pill is hidden, as the
    // drawer's toggle is.
    transfersEnabled ? countPossibleTransfers(userId) : null,
    getFilterNames(userId, query),
    // What the category picker offers first; see pickerHints below.
    loadCategoryHistory(userId),
  ]);

  return (
    <TransactionsView
      accounts={accounts}
      transferAccounts={transferAccounts}
      categories={categories}
      page={page}
      query={query}
      uncategorizedCount={uncategorizedCount}
      suggestedCount={suggestedCount}
      quickFilterCounts={{
        uncategorized: uncategorizedCount,
        toCheck: toApproveCount,
        possibleTransfers: possibleTransfersCount,
      }}
      transfersEnabled={transfersEnabled}
      isAiOn={aiCategorySuggestionsEnabled && isAiConfigured()}
      currency={currency}
      numberFormat={numberFormat}
      filterNames={filterNames}
      pickerHints={pickerHints(
        categoryHistory,
        page.items.map((tx) => tx.description),
      )}
    />
  );
}
