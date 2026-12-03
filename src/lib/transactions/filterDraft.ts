// The filter drawer's draft, and its conversion to and from the URL. The
// drawer edits a draft and writes the URL once, on Apply. Pure, so the Show
// strip's pills can be checked against the drawer: each pill's param must
// read back as the drawer's ticked box and be written back unchanged.

import type { LedgerUrlQuery } from "./pagination";

// The draft, in the shape the form fields speak: every value a string, because
// that is what an <input> and a <select> hold. It converts back to URL params
// on Apply, where an empty field simply means "unset".
export type Draft = {
  onlyUncategorized: boolean;
  onlyToCheck: boolean;
  possibleTransfers: boolean;
  showHiddenPairs: boolean;
  from: string;
  to: string;
  accountId: string;
  category: string;
  amountMin: string;
  amountMax: string;
};

export const TRANSFERS = "transfers";

export const draftFrom = (query: LedgerUrlQuery): Draft => ({
  onlyUncategorized: query.onlyUncategorized,
  onlyToCheck: query.onlyToCheck,
  possibleTransfers: query.possibleTransfers,
  showHiddenPairs: query.showHiddenPairs,
  from: query.from ?? "",
  to: query.to ?? "",
  accountId: query.accountId ?? "",
  category:
    query.category.kind === "any"
      ? ""
      : query.category.kind === "transfers"
        ? TRANSFERS
        : query.category.categoryId,
  amountMin: query.amountMin === null ? "" : String(query.amountMin),
  amountMax: query.amountMax === null ? "" : String(query.amountMax),
});

export const EMPTY_DRAFT: Draft = {
  onlyUncategorized: false,
  onlyToCheck: false,
  possibleTransfers: false,
  showHiddenPairs: false,
  from: "",
  to: "",
  accountId: "",
  category: "",
  amountMin: "",
  amountMax: "",
};

// A blank field clears its param rather than sending an empty string, so a
// cleared filter leaves no trace in the URL.
export const paramsFrom = (draft: Draft): Record<string, string | null> => ({
  uncat: draft.onlyUncategorized ? "1" : null,
  check: draft.onlyToCheck ? "1" : null,
  pairs: draft.possibleTransfers ? "1" : null,
  // Hidden pairs are a view of possible transfers, so they go with it.
  hidden: draft.possibleTransfers && draft.showHiddenPairs ? "1" : null,
  from: draft.from || null,
  to: draft.to || null,
  acct: draft.accountId || null,
  cat: draft.category || null,
  min: draft.amountMin || null,
  max: draft.amountMax || null,
});
