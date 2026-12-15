"use client";

import { type TransitionStartFunction, useEffect, useState } from "react";
import { categoryNamer } from "@/lib/categories/naming";
import { LEAVE_MS } from "@/lib/motion";
import type { LedgerCategory } from "@/lib/transactions/categories";
import {
  approve,
  type Categorisation,
  choose,
  fromTag,
  markTransfer,
  toTag,
  withdraw,
} from "@/lib/transactions/categorisation";
import {
  changeNotice,
  keepRows,
  type RowChange,
  recordChanges,
  restoredTags,
  undoNotice,
} from "@/lib/transactions/categoryUndo";
import type { LedgerPage, LedgerTransaction } from "@/lib/transactions/ledger";
import type { TaggedRow } from "@/lib/transactions/possibleTransfers";
import {
  bulkDeleteTransactions,
  bulkSetTransactionCategory,
  bulkSetTransactionTransfer,
  createAccountAndTransfer,
  createAndAssignCategory,
  restoreRows,
  setCategoryApproval,
  setTransactionCategory,
  setTransactionNote,
  setTransactionTransfer,
} from "./actions";
import type { NewCategoryInput } from "./CategoryCombobox";
import type { Notice } from "./useNotice";

export type LedgerAccount = {
  id: string;
  name: string;
  kind: "ASSET" | "LIABILITY";
};

// How long a changed row stays green.
const FRESH_MS = 900;

export type RowEdits = {
  /** The page's rows, changed as the user changes them, ahead of the server. */
  items: LedgerTransaction[];
  /** The user's categories and accounts, with any created here since. */
  categories: LedgerCategory[];
  transferAccounts: LedgerAccount[];
  /** Fading out after a delete or a pair action. */
  isLeaving: (id: string) => boolean;
  /** Just changed: flashes green. */
  isFresh: (id: string) => boolean;
  /** Changed in this view and no longer listed by it: kept, greyed. */
  isSettled: (id: string) => boolean;
  settledCount: number;
  categorise: (id: string, categoryId: string | null) => void;
  categoriseAll: (ids: string[], categoryId: string | null) => void;
  transfer: (id: string, accountId: string) => void;
  /** Rows that belong to the target account are left untouched. */
  transferAll: (ids: string[], accountId: string) => void;
  createCategory: (ids: string[], input: NewCategoryInput) => void;
  createAccount: (ids: string[], name: string) => void;
  /** Approves a pencilled category, or withdraws an approval. */
  approve: (id: string, isApproved: boolean) => void;
  remove: (ids: string[]) => void;
  /** Puts back the rows a category change touched. */
  undo: (changes: RowChange[]) => void;
  /** Whether a row's details card is open: the one opened while the Details
   *  pill is off, or every card not folded away while it is on. */
  isExpanded: (id: string) => boolean;
  /** Opens or folds a row's card. A card opens read-only, so this also
   *  closes any note editor in it. */
  toggleDetails: (tx: LedgerTransaction) => void;
  /** After the Details pill is pressed: no card folded, and the one whose
   *  note is being written stays open. */
  resetCards: () => void;
  /** The one row whose note is being written, and the note as it is typed. */
  editingId: string | null;
  noteDraft: string;
  setNoteDraft: (note: string) => void;
  startEditing: (tx: LedgerTransaction) => void;
  cancelEditing: () => void;
  /** Saves the note and goes back to the card, which now shows it. */
  saveNote: (id: string) => void;
  /** Sets the category cell of the rows named, leaving the rest as they are. */
  tagRows: (tags: TaggedRow[]) => void;
  /** Fades rows while an action on them runs (see `settle`). */
  fade: (ids: string[]) => void;
  /** Ends a fade: the faded rows leave, except those that `stay`. */
  settle: (faded: string[], stay: string[]) => void;
  /** Takes a freshly rendered page, keeping the `pinned` rows it no longer
   *  lists (a held pair's) and, outside the pair view, the rows changed here. */
  adopt: (page: LedgerPage, pinned: Set<string>) => void;
};

/**
 * The ledger's rows as the user edits them: categorisation, approval, notes
 * and deletes, shown at once and saved in `startTransition`. Every category
 * change is recorded for Undo, said in a notice, and kept on screen in this
 * view (named by `view`) even when the filter would now drop it.
 */
export function useRowEdits({
  page,
  view,
  isDetailsOpen,
  categories: initialCategories,
  transferAccounts: initialTransferAccounts,
  startTransition,
  showNotice,
}: {
  page: LedgerPage;
  view: string;
  /** The Details pill: every row's card open at once. */
  isDetailsOpen: boolean;
  categories: LedgerCategory[];
  transferAccounts: LedgerAccount[];
  startTransition: TransitionStartFunction;
  showNotice: (notice: Notice) => void;
}): RowEdits {
  // Local mirror of the server-rendered rows so mutations can apply
  // optimistically; re-adopted whenever the server re-renders the page.
  const [items, setItems] = useState<LedgerTransaction[]>(page.items);
  const [categories, setCategories] = useState(initialCategories);
  const [transferAccounts, setTransferAccounts] = useState(
    initialTransferAccounts,
  );
  const [leavingIds, setLeavingIds] = useState<Set<string>>(new Set());
  // Which row's details card is open while the pill is off; while it is on,
  // the rows whose card has been folded away.
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [foldedIds, setFoldedIds] = useState<ReadonlySet<string>>(new Set());
  // The one row whose note is being written, if any.
  const [editingId, setEditingId] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState("");
  // The rows changed in this view: they stay on screen until the query
  // changes, even when a filter stops listing them, so the user sees what
  // they did. `freshIds` are the ones just changed, which flash green.
  const [kept, setKept] = useState<{ view: string; ids: string[] }>({
    view,
    ids: [],
  });
  if (kept.view !== view) setKept({ view, ids: [] });
  const [freshIds, setFreshIds] = useState<Set<string>>(new Set());

  // Rows changed in this view that the page no longer lists (they left the
  // filter): kept where they were, greyed with a tick. The pair view keeps
  // pairs its own way.
  const pageIds = new Set(page.items.map((row) => row.id));
  const keptIds = new Set(kept.ids);
  const isSettled = (id: string) =>
    page.pairs === null && keptIds.has(id) && !pageIds.has(id);

  // The changed rows' green fades after a moment.
  useEffect(() => {
    if (freshIds.size === 0) return;
    const timer = setTimeout(() => setFreshIds(new Set()), FRESH_MS);
    return () => clearTimeout(timer);
  }, [freshIds]);

  useEffect(() => {
    setCategories(initialCategories);
    setTransferAccounts(initialTransferAccounts);
  }, [initialCategories, initialTransferAccounts]);

  const adopt = (next: LedgerPage, pinned: Set<string>) => {
    const listed = new Set(next.items.map((row) => row.id));
    setItems((prev) =>
      next.pairs === null
        ? keepRows(prev, next.items, keptIds)
        : [
            ...next.items,
            ...prev.filter((row) => pinned.has(row.id) && !listed.has(row.id)),
          ],
    );
  };

  const tagRows = (tags: TaggedRow[]) => {
    const byId = new Map(tags.map((tag) => [tag.id, tag]));
    setItems((prev) =>
      prev.map((row) => {
        const tag = byId.get(row.id);
        return tag ? { ...row, ...tag } : row;
      }),
    );
  };

  const fade = (ids: string[]) =>
    setLeavingIds((prev) => new Set([...prev, ...ids]));

  const settle = (faded: string[], stay: string[]) => {
    const stays = new Set(stay);
    const fadedIds = new Set(faded);
    setItems((prev) =>
      prev.filter((t) => !fadedIds.has(t.id) || stays.has(t.id)),
    );
    setLeavingIds(
      (prev) => new Set([...prev].filter((id) => !fadedIds.has(id))),
    );
  };

  // Records a category change, shows it on the rows and in the corner with
  // an Undo, and keeps the rows on screen in this view even if the filter
  // would now drop them. `target` names what the rows became.
  const changeRows = (ids: string[], after: Categorisation, target: string) => {
    const chosen = new Set(ids);
    const touched = items.filter((row) => chosen.has(row.id));
    if (touched.length === 0) return;
    const changes = recordChanges(touched, after);
    tagRows(changes.map(({ id }) => ({ id, ...toTag(after) })));
    setKept((prev) => ({ view: prev.view, ids: [...prev.ids, ...ids] }));
    setFreshIds(new Set(ids));
    showNotice({
      ...changeNotice(
        touched.map((row) => row.description),
        target,
      ),
      undo: { kind: "rows", changes },
    });
  };

  const categoryName = (categoryId: string | null) => {
    if (categoryId === null) return "Uncategorised";
    const category = categories.find(({ id }) => id === categoryId);
    return category ? categoryNamer(categories)(category) : "a category";
  };

  const transferName = (accountId: string) =>
    `Transfer to ${transferAccounts.find((account) => account.id === accountId)?.name ?? "another account"}`;

  const categorise = (transactionId: string, categoryId: string | null) => {
    changeRows([transactionId], choose(categoryId), categoryName(categoryId));
    startTransition(async () => {
      await setTransactionCategory({ transactionId, categoryId });
    });
  };

  const categoriseAll = (ids: string[], categoryId: string | null) => {
    changeRows(ids, choose(categoryId), categoryName(categoryId));
    startTransition(async () => {
      await bulkSetTransactionCategory({ transactionIds: ids, categoryId });
    });
  };

  const transfer = (transactionId: string, accountId: string) => {
    changeRows(
      [transactionId],
      markTransfer(accountId),
      transferName(accountId),
    );
    startTransition(async () => {
      await setTransactionTransfer({ transactionId, accountId });
    });
  };

  // The server skips a row already in the target account too: a transfer to
  // itself is meaningless.
  const transferAll = (chosen: string[], accountId: string) => {
    const isChosen = new Set(chosen);
    const ids = items
      .filter((t) => isChosen.has(t.id) && t.accountId !== accountId)
      .map((t) => t.id);
    changeRows(ids, markTransfer(accountId), transferName(accountId));
    if (ids.length === 0) return;
    startTransition(async () => {
      await bulkSetTransactionTransfer({ transactionIds: ids, accountId });
    });
  };

  // Creating the account or category and tagging the rows is one action, so
  // the rows change when it answers. Undo puts the rows back and leaves what
  // was created.
  const createAccount = (ids: string[], name: string) => {
    startTransition(async () => {
      const created = await createAccountAndTransfer({
        transactionIds: ids,
        name,
      });
      setTransferAccounts((prev) =>
        [...prev, created].sort((a, b) => a.name.localeCompare(b.name)),
      );
      changeRows(ids, markTransfer(created.id), `Transfer to ${created.name}`);
    });
  };

  const createCategory = (ids: string[], input: NewCategoryInput) => {
    startTransition(async () => {
      const created = await createAndAssignCategory({
        transactionIds: ids,
        ...input,
      });
      // A name that already existed answers with that category, which the list
      // may hold.
      setCategories((prev) =>
        [...prev.filter(({ id }) => id !== created.id), created].sort(
          (a, b) =>
            a.type.localeCompare(b.type) || a.label.localeCompare(b.label),
        ),
      );
      changeRows(ids, choose(created.id), created.label);
    });
  };

  const approveRow = (transactionId: string, isApproved: boolean) => {
    setItems((prev) =>
      prev.map((t) =>
        t.id === transactionId
          ? { ...t, ...toTag((isApproved ? approve : withdraw)(fromTag(t))) }
          : t,
      ),
    );
    startTransition(async () => {
      await setCategoryApproval({
        transactionIds: [transactionId],
        approved: isApproved,
      });
    });
  };

  // Rows that no longer belong on screen fade before they go, so the eye can
  // follow what a delete just did. The server's next render drops them for
  // good; this only covers the moment in between.
  const remove = (ids: string[]) => {
    fade(ids);
    setTimeout(() => settle(ids, []), LEAVE_MS);
    startTransition(async () => {
      await bulkDeleteTransactions({ transactionIds: ids });
    });
  };

  // Rows change when the server answers, not before: a row changed since
  // keeps its newer change, and the notice says how many did.
  const undo = (changes: RowChange[]) => {
    startTransition(async () => {
      const { restored, skipped } = await restoreRows({ rows: changes });
      tagRows(restoredTags(changes, restored));
      showNotice({
        text: undoNotice(restored.length, skipped.length),
        undo: null,
      });
    });
  };

  const isExpanded = (id: string) =>
    isDetailsOpen ? !foldedIds.has(id) : expandedId === id;

  const toggleDetails = (tx: LedgerTransaction) => {
    if (isDetailsOpen) {
      setFoldedIds((prev) => {
        const next = new Set(prev);
        if (next.has(tx.id)) next.delete(tx.id);
        else next.add(tx.id);
        return next;
      });
      if (editingId === tx.id) setEditingId(null);
      return;
    }
    setExpandedId(expandedId === tx.id ? null : tx.id);
    setEditingId(null);
  };

  const resetCards = () => {
    setFoldedIds(new Set());
    setExpandedId(editingId);
  };

  const startEditing = (tx: LedgerTransaction) => {
    setEditingId(tx.id);
    setNoteDraft(tx.note ?? "");
  };

  const saveNote = (transactionId: string) => {
    const note = noteDraft.trim();
    setItems((prev) =>
      prev.map((t) =>
        t.id === transactionId ? { ...t, note: note || null } : t,
      ),
    );
    setEditingId(null);
    startTransition(async () => {
      await setTransactionNote({ transactionId, note });
    });
  };

  return {
    items,
    categories,
    transferAccounts,
    isLeaving: (id) => leavingIds.has(id),
    isFresh: (id) => freshIds.has(id),
    isSettled,
    settledCount: items.filter((row) => isSettled(row.id)).length,
    categorise,
    categoriseAll,
    transfer,
    transferAll,
    createCategory,
    createAccount,
    approve: approveRow,
    remove,
    undo,
    isExpanded,
    toggleDetails,
    resetCards,
    editingId,
    noteDraft,
    setNoteDraft,
    startEditing,
    cancelEditing: () => setEditingId(null),
    saveNote,
    tagRows,
    fade,
    settle,
    adopt,
  };
}
