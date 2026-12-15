"use client";

import { useRouter, useSearchParams } from "next/navigation";
import {
  type TransitionStartFunction,
  useEffect,
  useRef,
  useState,
} from "react";
import { useDebouncedCallback } from "@/lib/hooks/useDebouncedCallback";
import type { LedgerUrlQuery } from "@/lib/transactions/pagination";
import {
  type QuickFilterKey,
  quickFilterPatch,
} from "@/lib/transactions/quickFilters";
import type { SortColumn, SortDir } from "@/lib/transactions/server";

/** URL parameters to set; null or empty removes one. */
export type LedgerUrlPatch = Record<string, string | null>;

export type LedgerUrl = {
  /** What the search box holds: ahead of the URL while a search is pending. */
  search: string;
  /** The user typed in the search box. */
  setSearch: (value: string) => void;
  /** Empties the search box and the ledger's search with it. */
  clearSearch: () => void;
  /** Narrows the ledger (a chip cleared, the filter drawer applied), from page 1. */
  filter: (patch: LedgerUrlPatch) => void;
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
 * exactly the requested page and back/forward and shared links work. Filter
 * and sort changes replace the history entry (and reset to page 1); turning
 * the page pushes, so the back button steps through pages. Navigations run in
 * `startTransition`, the ledger's own.
 */
export function useLedgerUrl(
  query: LedgerUrlQuery,
  startTransition: TransitionStartFunction,
): LedgerUrl {
  const router = useRouter();
  const searchParams = useSearchParams();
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

  const navigate = (patch: LedgerUrlPatch, mode: "push" | "replace") => {
    const params = new URLSearchParams(searchParams.toString());
    for (const [key, value] of Object.entries(patch)) {
      if (value === null || value === "") params.delete(key);
      else params.set(key, value);
    }
    const qs = params.toString();
    startTransition(() => {
      router[mode](qs ? `/transactions?${qs}` : "/transactions", {
        scroll: false,
      });
    });
  };

  const runSearch = useDebouncedCallback((value: string) => {
    // Record what the URL is being asked for, so the sync effect above can
    // recognise the answer as ours. Trimmed, because that is what is sent.
    const next = value.trim();
    sentSearchRef.current = next;
    navigate({ q: next || null, page: null }, "replace");
  }, 300);

  const setSearch = (value: string) => {
    setSearchBox(value);
    runSearch(value);
  };

  const sortBy = (column: SortColumn) => {
    const dir: SortDir =
      query.sortColumn === column && query.sortDir === "desc" ? "asc" : "desc";
    // The default order (date desc) keeps a clean URL.
    if (column === "date" && dir === "desc") {
      navigate({ sort: null, dir: null, page: null }, "replace");
    } else {
      navigate({ sort: column, dir, page: null }, "replace");
    }
  };

  // The Details pill lives in the URL, as the strip's other pills do, but it
  // is not part of the ledger query: it changes how the rows look, not which
  // rows the server sends. So it rewrites the address (Next folds that into
  // useSearchParams) rather than navigating.
  const isDetailsOpen = searchParams.get("details") === "1";
  const toggleDetailsOpen = () => {
    const params = new URLSearchParams(searchParams.toString());
    if (isDetailsOpen) params.delete("details");
    else params.set("details", "1");
    const qs = params.toString();
    window.history.replaceState(
      null,
      "",
      qs ? `/transactions?${qs}` : "/transactions",
    );
  };

  return {
    search,
    setSearch,
    clearSearch: () => setSearch(""),
    filter: (patch) => navigate({ ...patch, page: null }, "replace"),
    toggleQuickFilter: (key) =>
      navigate(quickFilterPatch(key, query), "replace"),
    sortBy,
    goToPage: (page) =>
      navigate({ page: page <= 1 ? null : String(page) }, "push"),
    isDetailsOpen,
    toggleDetailsOpen,
  };
}
