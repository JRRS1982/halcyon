"use client";

import { type TransitionStartFunction, useState, useTransition } from "react";
import { MAX_PAIRS_PER_ACTION } from "@/lib/transactions/limits";
import {
  approvalState,
  approveAllOffer,
  approveNotice,
  beforeTags,
  dismissNotice,
  type MarkedPair,
  pairKey,
  transferTags,
  UNTAGGED,
  withdrawNotice,
  withHeldPairs,
} from "@/lib/transactions/possibleTransfers";
import type {
  LedgerPage,
  LedgerPair,
  LedgerTransaction,
} from "@/lib/transactions/server";
import {
  dismissPairs,
  markPairsAsTransfer,
  unhidePairs,
  unmarkPairsAsTransfer,
} from "./actions";
import type { Notice, PairIds } from "./useNotice";
import type { RowEdits } from "./useRowEdits";

// A pair on screen: its two rows, and where its approval stands.
export type ShownPair = {
  pair: LedgerPair;
  out: LedgerTransaction;
  into: LedgerTransaction;
  // Each row is a transfer to the other row's account.
  isApproved: boolean;
  // No warning, so Approve all may take it.
  isEligible: boolean;
  isHeld: boolean;
};

// A pair approved or withdrawn in this view. `marked` is what its rows held
// before this view approved it; null when it has not. `isEligible` is
// whether it had no warning as it stood when its button was last pressed.
type HeldPair = {
  pair: LedgerPair;
  marked: MarkedPair | null;
  isEligible: boolean;
};

// The held pairs of one view (a query), and the keys of the pairs that were
// on screen when the first of them was held.
type Held = { view: string; pairs: HeldPair[]; onScreen: string[] };

const NOTHING_HELD = { pairs: [], onScreen: [] };

// The page's Approve all, as the button a click came from.
const ALL = "all";

export const keyOf = ({ outId, inId }: PairIds) => pairKey(outId, inId);

export const idsOf = (pairs: PairIds[]) =>
  pairs.flatMap(({ outId, inId }) => [outId, inId]);

export type PairReview = {
  /** The pairs on screen with their rows: the page's, and the held ones. */
  shown: ShownPair[];
  /** How many of the page's pairs are on screen. */
  listedCount: number;
  /** Held pairs the page no longer lists. */
  heldUnlistedCount: number;
  /** Pairs the page lists that wait behind the held ones (see `showWaiting`). */
  waiting: number;
  /** The rows of the held pairs, which stay when a new page arrives. */
  heldRowIds: Set<string>;
  /** Pairs with both rows ticked. */
  selectedPairs: PairIds[];
  /** The page's Approve all, when the view offers one. */
  offer: ReturnType<typeof approveAllOffer<ShownPair>>;
  /** An approval or a withdrawal is waiting on the server. */
  isApproving: boolean;
  isSavingAll: boolean;
  isSavingPair: (pair: LedgerPair) => boolean;
  /** The page's Approve all, or its way back. */
  approveAll: () => void;
  /** A pair's own Approve transfer, or its way back. */
  toggleApproval: (entry: ShownPair) => void;
  /** Mark as transfer: the ticked pairs not approved yet. */
  markSelected: () => void;
  /** Not a transfer: hides the ticked pairs, with an Undo. */
  dismissSelected: () => void;
  /** Unhide: brings the ticked hidden pairs back. */
  unhideSelected: () => void;
  /** Undoes Not a transfer. */
  undoDismiss: (pairs: PairIds[]) => void;
  /** Lets the held pairs go, which shows the ones waiting behind them. */
  showWaiting: () => void;
};

/**
 * The possible-transfers review: approving pairs (one, or the page's Approve
 * all), withdrawing an approval, Mark as transfer, Not a transfer and Unhide.
 * A pair approved or withdrawn stays on screen until the query (`view`)
 * changes, even when a filter stops listing it, so the click that undoes it
 * is always in reach.
 */
export function usePairReview({
  page,
  isShowingHidden,
  view,
  rows,
  selected,
  clearSelection,
  startTransition,
  showNotice,
}: {
  page: LedgerPage;
  isShowingHidden: boolean;
  view: string;
  rows: Pick<RowEdits, "items" | "tagRows" | "fade" | "settle">;
  selected: Set<string>;
  clearSelection: () => void;
  startTransition: TransitionStartFunction;
  showNotice: (notice: Notice) => void;
}): PairReview {
  // Approving a pair, or withdrawing that. Its own transition: the approval
  // buttons wait on it, and nothing else does. `saving` is the button that
  // was pressed (a pair's key, or ALL), which says so until the answer comes.
  const [isApproving, startApproving] = useTransition();
  const [saving, setSaving] = useState<string | null>(null);
  const [held, setHeld] = useState<Held>({ view, ...NOTHING_HELD });
  if (held.view !== view) setHeld({ view, ...NOTHING_HELD });
  const heldByKey = new Map(
    held.pairs.map((heldPair) => [keyOf(heldPair.pair), heldPair]),
  );
  const heldRowIds = new Set(idsOf(held.pairs.map(({ pair }) => pair)));

  const pairs = page.pairs ?? [];
  // While pairs are held, the page keeps the pairs it had when the first was.
  // Under a filter an approved pair no longer matches, the refreshed page
  // lists the pairs after it instead, moved up. Those wait: were they to join,
  // Approve all would offer itself again for pairs nobody has looked at, and
  // its second click would approve them rather than withdraw.
  const keptOnScreen = new Set(held.onScreen);
  const listed = pairs.filter(
    (pair) => held.pairs.length === 0 || keptOnScreen.has(keyOf(pair)),
  );
  // Each pair on screen with its rows: the page's, plus the held ones it no
  // longer lists. A pair whose rows are fading out after an action is gone.
  const rowById = new Map(rows.items.map((row) => [row.id, row]));
  const shown: ShownPair[] = withHeldPairs(
    listed,
    held.pairs.map(({ pair }) => pair),
  ).flatMap((pair) => {
    const out = rowById.get(pair.outId);
    const into = rowById.get(pair.inId);
    if (!out || !into) return [];
    // Read off the rows as they are now, not as the page last had them.
    const { isTaggedElsewhere, ...state } = approvalState(
      pair,
      out,
      into,
      heldByKey.get(keyOf(pair)) ?? null,
    );
    return [{ pair: { ...pair, isTaggedElsewhere }, out, into, ...state }];
  });
  const listedKeys = new Set(pairs.map(keyOf));
  const heldUnlistedCount = shown.filter(
    ({ pair }) => !listedKeys.has(keyOf(pair)),
  ).length;

  // Pairs whose both rows are ticked: a pair is ticked as one, so this is
  // every pair the selection touches.
  const tickedPairs = shown.filter(
    ({ pair }) => selected.has(pair.outId) && selected.has(pair.inId),
  );
  const selectedPairs: PairIds[] = tickedPairs.map(
    ({ pair: { outId, inId } }) => ({ outId, inId }),
  );

  // Keeps pairs on screen from here on, each remembering whether it had a
  // warning as it stood when its button was pressed. The first pair held
  // also fixes the page: see `listed`.
  const hold = (chosen: ShownPair[]) =>
    setHeld((prev) => {
      const pressed = new Map(
        chosen.map((entry) => [keyOf(entry.pair), entry]),
      );
      const known = new Set(prev.pairs.map(({ pair }) => keyOf(pair)));
      return {
        view: prev.view,
        onScreen:
          prev.pairs.length === 0
            ? shown.map(({ pair }) => keyOf(pair))
            : prev.onScreen,
        pairs: [
          ...prev.pairs.map((heldPair) => {
            const entry = pressed.get(keyOf(heldPair.pair));
            return entry
              ? { ...heldPair, isEligible: entry.isEligible }
              : heldPair;
          }),
          ...chosen
            .filter(({ pair }) => !known.has(keyOf(pair)))
            .map(({ pair, isEligible }) => ({
              pair,
              marked: null,
              isEligible,
            })),
        ],
      };
    });

  // Applies an action's answer to the held pairs; null lets one go. An answer
  // that arrives after the user moved on finds that view's pairs gone.
  const updateHeld = (change: (pair: HeldPair) => HeldPair | null) =>
    setHeld((prev) =>
      prev.view === view
        ? { ...prev, pairs: prev.pairs.flatMap((pair) => change(pair) ?? []) }
        : prev,
    );

  // Marks each pair as a transfer, each row to the other row's account, and
  // keeps it on screen. The rows change when the server answers, not before:
  // they never show a transfer that was not stored. `from` is the button
  // pressed, if it was an approval button; `left` is the warned pairs Approve
  // all passed over, for the notice.
  const approvePairs = (chosen: ShownPair[], from: string | null, left = 0) => {
    const sent = chosen.slice(0, MAX_PAIRS_PER_ACTION);
    if (isApproving || sent.length === 0) return;
    hold(sent);
    setSaving(from);
    startApproving(async () => {
      const { marked, skipped } = await markPairsAsTransfer({
        pairs: sent.map(({ pair: { outId, inId } }) => ({ outId, inId })),
      });
      const before = new Map(marked.map((pair) => [keyOf(pair), pair]));
      rows.tagRows(
        sent.flatMap(({ pair, out, into }) =>
          before.has(keyOf(pair)) ? transferTags(out, into) : [],
        ),
      );
      // A pair the server would not mark is not kept: the refreshed page
      // decides whether it is still listed.
      const asked = new Set(sent.map(({ pair }) => keyOf(pair)));
      updateHeld((heldPair) => {
        const key = keyOf(heldPair.pair);
        if (!asked.has(key)) return heldPair;
        const was = before.get(key);
        return was ? { ...heldPair, marked: was } : null;
      });
      setSaving(null);
      showNotice({
        text: approveNotice(marked.length, left, skipped),
        undo: null,
      });
    });
  };

  // Withdraws an approval: each row goes back to what the server said it held
  // when this view approved the pair, or to uncategorised for a pair marked
  // before this visit.
  const withdrawPairs = (chosen: ShownPair[], from: string) => {
    const kept = chosen.slice(0, MAX_PAIRS_PER_ACTION);
    if (isApproving || kept.length === 0) return;
    const remembered = new Map(
      held.pairs.map(({ pair, marked }) => [keyOf(pair), marked]),
    );
    const sent = kept.map(
      ({ pair: { outId, inId } }) =>
        remembered.get(pairKey(outId, inId)) ?? {
          outId,
          inId,
          outBefore: UNTAGGED,
          inBefore: UNTAGGED,
        },
    );
    hold(kept);
    setSaving(from);
    startApproving(async () => {
      const { skipped } = await unmarkPairsAsTransfer({ pairs: sent });
      const leftAlone = new Set(skipped.map(keyOf));
      const restored = sent.filter((pair) => !leftAlone.has(keyOf(pair)));
      rows.tagRows(restored.flatMap(beforeTags));
      const putBack = new Set(restored.map(keyOf));
      updateHeld((heldPair) =>
        putBack.has(keyOf(heldPair.pair))
          ? { ...heldPair, marked: null }
          : heldPair,
      );
      setSaving(null);
      // A pair with nothing remembered went to uncategorised, not "back".
      const asTheyWere = restored.filter((pair) =>
        remembered.get(keyOf(pair)),
      ).length;
      showNotice({
        text: withdrawNotice(
          asTheyWere,
          restored.length - asTheyWere,
          skipped.length,
        ),
        undo: null,
      });
    });
  };

  // The page's Approve all: every pair without a warning, then the way back.
  const offer =
    page.pairs !== null && !isShowingHidden ? approveAllOffer(shown) : null;

  const approveAll = () => {
    if (!offer) return;
    if (offer.action === "withdraw") {
      withdrawPairs(offer.pairs, ALL);
      return;
    }
    approvePairs(
      offer.pairs,
      ALL,
      shown.filter((pair) => !pair.isEligible && !pair.isApproved).length,
    );
  };

  const toggleApproval = (entry: ShownPair) => {
    if (entry.isApproved) withdrawPairs([entry], keyOf(entry.pair));
    else approvePairs([entry], keyOf(entry.pair));
  };

  const markSelected = () => {
    if (isApproving) return;
    approvePairs(
      tickedPairs.filter(({ isApproved }) => !isApproved),
      null,
    );
    clearSelection();
  };

  // The chosen pairs' rows fade while their action runs. Once it answers, the
  // pairs it acted on leave the list and the rest come back: a pair the
  // server did not store must not stay hidden with nothing behind it.
  const settlePairs = (chosen: PairIds[], stayed: PairIds[]) =>
    rows.settle(idsOf(chosen), idsOf(stayed));

  // "Not a transfer" hides the pairs (with an Undo); "Unhide" brings hidden
  // ones back. Either way they leave this view.
  const dismissSelected = () => {
    const chosen = selectedPairs;
    rows.fade(idsOf(chosen));
    clearSelection();
    startTransition(async () => {
      const outcome = await dismissPairs({ pairs: chosen });
      if (!outcome.ok) {
        settlePairs(chosen, chosen);
        showNotice({ text: outcome.reason, undo: null });
        return;
      }
      settlePairs(chosen, outcome.skipped);
      const isSkipped = (pair: PairIds) =>
        outcome.skipped.some(
          (s) => s.outId === pair.outId && s.inId === pair.inId,
        );
      const hidden = chosen.filter((pair) => !isSkipped(pair));
      showNotice({
        text: dismissNotice(hidden.length, outcome.skipped.length),
        undo: hidden.length > 0 ? { kind: "pairs", pairs: hidden } : null,
      });
    });
  };

  const unhideSelected = () => {
    const chosen = selectedPairs;
    rows.fade(idsOf(chosen));
    clearSelection();
    startTransition(async () => {
      await unhidePairs({ pairs: chosen });
      settlePairs(chosen, []);
    });
  };

  const undoDismiss = (pairs: PairIds[]) =>
    startTransition(async () => {
      await unhidePairs({ pairs });
    });

  // The selection goes too: it may name rows that are leaving.
  const showWaiting = () => {
    setHeld({ view, ...NOTHING_HELD });
    clearSelection();
  };

  return {
    shown,
    listedCount: listed.length,
    heldUnlistedCount,
    waiting: pairs.length - listed.length,
    heldRowIds,
    selectedPairs,
    offer,
    isApproving,
    isSavingAll: isApproving && saving === ALL,
    isSavingPair: (pair) => isApproving && saving === keyOf(pair),
    approveAll,
    toggleApproval,
    markSelected,
    dismissSelected,
    unhideSelected,
    undoDismiss,
    showWaiting,
  };
}
