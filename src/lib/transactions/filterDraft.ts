// The filter drawer's draft, and its conversion to and from the ledger's
// query. The drawer edits a draft and writes the URL once, on Apply. Pure, so
// the Show strip's pills can be checked against the drawer: each pill must
// read back as the drawer's ticked box and be written back unchanged.

import {
  amountOrNull,
  categoryFilterFrom,
  idOrNull,
  isoDateOrNull,
  type LedgerChange,
  type LedgerUrlQuery,
} from "./ledgerUrl";

// The draft, in the shape the form fields speak: every value a string, because
// that is what an <input> and a <select> hold. It converts back to the query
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

// Read by the URL's own rules, so a blank or malformed field clears its filter
// rather than leaving a param the ledger then ignores.
export const changeFrom = (draft: Draft): LedgerChange => ({
  onlyUncategorized: draft.onlyUncategorized,
  onlyToCheck: draft.onlyToCheck,
  possibleTransfers: draft.possibleTransfers,
  showHiddenPairs: draft.showHiddenPairs,
  from: isoDateOrNull(draft.from),
  to: isoDateOrNull(draft.to),
  accountId: idOrNull(draft.accountId),
  category: categoryFilterFrom(draft.category),
  amountMin: amountOrNull(draft.amountMin),
  amountMax: amountOrNull(draft.amountMax),
});
