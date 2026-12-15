"use client";

import { useRouter, useSearchParams } from "next/navigation";
import {
  type TransitionStartFunction,
  useEffect,
  useRef,
  useState,
} from "react";
import { useDebouncedCallback } from "@/lib/hooks/useDebouncedCallback";
import type { SortColumn } from "@/lib/transactions/ledger";
import {
  type LedgerChange,
  type LedgerUrlQuery,
  ledgerHref,
  parseLedgerView,
  patchLedgerQuery,
  sortChange,
} from "@/lib/transactions/ledgerUrl";
import {
  type QuickFilterKey,
  quickFilterChange,
} from "@/lib/transactions/quickFilters";

export type LedgerUrl = {
  /** What the search box holds: ahead of the URL while a search is pending. */
  search: string;
  /** The user typed in the search box. */
  setSearch: (value: string) => void;
  /** Empties the search box and the ledger's search with it. */
  clearSearch: () => void;
  /** Narrows the ledger (a chip cleared, the filter drawer applied), from page 1. */
  filter: (change: LedgerChange) => void;
  toggleQuickFilter: (key: QuickFilterKey) => void;
  sortBy: (column: SortColumn) => void;
  goToPage: (page: number) => void;
  /** The Details pill: every row's card open at once (`?details=1`). */
  isDetailsOpen: boolean;
  /** Presses the Details pill, without asking the server for the page. */
  toggleDetailsOpen: () => void;
};

/**
 * The ledger's query, read from and written to the URL, so the server renders
 * exactly the requested page and back/forward and shared links work. Every
 * change to the query goes through `patchLedgerQuery` and out through
 * `ledgerHref`, so the rules (back to page one, a clean URL) live in
 * ledgerUrl.ts; the Details pill changes only the view, so it goes straight
 * out through `ledgerHref`. Filter and sort
 * changes replace the history entry; turning the page pushes, so the back
 * button steps through pages. Navigations run in `startTransition`, the
 * ledger's own.
 */
export function useLedgerUrl(
  query: LedgerUrlQuery,
  startTransition: TransitionStartFunction,
): LedgerUrl {
  const router = useRouter();
  // How the rows look (the Details pill): kept in the URL, outside the query.
  const view = parseLedgerView(useSearchParams());
  const [search, setSearchBox] = useState(query.search);
  // The search value we last asked the URL for — see the sync effect below.
  const sentSearchRef = useRef(query.search);

  // Keep the search box in step with the URL (e.g. back/forward navigation)
  // — but never adopt the echo of our own typing.
  //
  // `q` is debounced 300ms and then round-trips through the server, so the
  // `query.search` that comes back is always older than what is in the box by
  // however long that took. Adopting it deletes every character typed in
  // between, which reads as the box swallowing your input as you type.
  // Comparing against what we last asked the URL for tells the two apart: an
  // echo matches, a back/forward navigation does not.
  useEffect(() => {
    if (query.search === sentSearchRef.current) return;
    sentSearchRef.current = query.search;
    setSearchBox(query.search);
  }, [query.search]);

  const navigate = (change: LedgerChange, mode: "push" | "replace") => {
    const next = patchLedgerQuery(query, change);
    startTransition(() => {
      router[mode](ledgerHref(next, view), { scroll: false });
    });
    return next;
  };

  const runSearch = useDebouncedCallback((value: string) => {
    // Record what the URL is being asked for, so the sync effect above can
    // recognise the answer as ours: the search as the URL holds it, trimmed
    // and cut to length.
    sentSearchRef.current = navigate({ search: value }, "replace").search;
  }, 300);

  const setSearch = (value: string) => {
    setSearchBox(value);
    runSearch(value);
  };

  // The Details pill: carried through every navigation above, and pressed by
  // rewriting the address (Next folds that into useSearchParams) rather than
  // navigating, since it changes how the rows look, not which rows.
  const toggleDetailsOpen = () => {
    window.history.replaceState(
      null,
      "",
      ledgerHref(query, { isDetailsOpen: !view.isDetailsOpen }),
    );
  };

  return {
    search,
    setSearch,
    clearSearch: () => setSearch(""),
    filter: (change) => navigate(change, "replace"),
    toggleQuickFilter: (key) =>
      navigate(quickFilterChange(key, query), "replace"),
    sortBy: (column) => navigate(sortChange(query, column), "replace"),
    goToPage: (page) => navigate({ page }, "push"),
    isDetailsOpen: view.isDetailsOpen,
    toggleDetailsOpen,
  };
}
