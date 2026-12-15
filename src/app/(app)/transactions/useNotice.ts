"use client";

import { type RefObject, useEffect, useRef, useState } from "react";
import type { RowChange } from "@/lib/transactions/categoryUndo";
import type { PossiblePair } from "@/lib/transactions/possibleTransfers";

// How long a notice stays unattended. It does not close while the pointer or
// focus is on it (WCAG 2.2.1), and Show hidden pairs is there after it goes.
export const NOTICE_MS = 8000;

export type PairIds = Pick<PossiblePair, "outId" | "inId">;

// What Undo reverses: the pairs "Not a transfer" hid, or a category change.
export type Undo =
  | { kind: "pairs"; pairs: PairIds[] }
  | { kind: "rows"; changes: RowChange[] };

// What an action reports back: a sentence (after a bold lead, when it names
// the rows), and what Undo reverses. A category change also offers Keep,
// named for what it keeps.
export type Notice = {
  lead?: string;
  text: string;
  keepLabel?: string;
  undo: Undo | null;
};

export type LedgerNotice = {
  /** The notice on screen. Each has its own id, so one that repeats the last
   *  still replaces it on the page. */
  current: (Notice & { id: number }) | null;
  /** The pointer or focus is on it, which pauses it. */
  isHeld: boolean;
  show: (next: Notice) => void;
  /** Runs the notice's Undo, and closes it. */
  undo: () => void;
  /** Accepts the change and closes the notice now. */
  keep: () => void;
  /** The notice's own element, and what pauses it while it is attended. */
  toastRef: RefObject<HTMLDivElement | null>;
  holdHandlers: {
    onMouseEnter: () => void;
    onMouseLeave: () => void;
    onFocus: () => void;
    onBlur: () => void;
  };
};

// Whether a key press is typing: Ctrl+Z there is the field's own undo.
const isTypingIn = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement &&
  (target.isContentEditable ||
    target.matches(
      "textarea, select, [role=combobox], input:not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit])",
    ));

const rowIdsOf = (undo: Undo): string[] =>
  undo.kind === "rows"
    ? undo.changes.map(({ id }) => id)
    : undo.pairs.flatMap(({ outId, inId }) => [outId, inId]);

/**
 * The ledger's corner notice: what the last action did, with its Undo. It
 * closes after NOTICE_MS unattended, pauses while hovered or focused, and
 * answers Ctrl/Cmd+Z while it offers an Undo. `onUndo` does the reversing;
 * `searchRef` is where focus goes when no changed row is left to take it.
 */
export function useNotice({
  onUndo,
  searchRef,
}: {
  onUndo: (undo: Undo) => void;
  searchRef: RefObject<HTMLInputElement | null>;
}): LedgerNotice {
  const [notice, setNotice] = useState<LedgerNotice["current"]>(null);
  const noticeCount = useRef(0);
  const [isHeld, setHeld] = useState(false);
  // How long the notice on screen has left, so a pause resumes it.
  const noticeLeft = useRef({ id: 0, ms: NOTICE_MS });
  const toastRef = useRef<HTMLDivElement>(null);

  // A notice closes once it has been on screen, unattended, for NOTICE_MS.
  // Hover or focus pauses it, as it does the countdown bar, rather than
  // starting it again.
  useEffect(() => {
    if (!notice || isHeld) return;
    if (noticeLeft.current.id !== notice.id)
      noticeLeft.current = { id: notice.id, ms: NOTICE_MS };
    const started = Date.now();
    const timer = setTimeout(() => setNotice(null), noticeLeft.current.ms);
    return () => {
      clearTimeout(timer);
      if (noticeLeft.current.id === notice.id)
        noticeLeft.current.ms -= Date.now() - started;
    };
  }, [notice, isHeld]);

  const show = (next: Notice) => {
    noticeCount.current += 1;
    setHeld(false);
    setNotice({ ...next, id: noticeCount.current });
  };

  const close = () => {
    setNotice(null);
    setHeld(false);
  };

  // Closing the notice from one of its buttons would drop focus to the page.
  // It goes to the category box of the first changed row still on screen,
  // else the search box. Ctrl+Z from elsewhere leaves focus where it is.
  const returnFocus = (rowIds: string[]) => {
    if (!toastRef.current?.contains(document.activeElement)) return;
    const categoryBox = rowIds
      .map((id) =>
        document.querySelector<HTMLElement>(
          `tr[data-row-id="${id}"] [data-category-cell] button`,
        ),
      )
      .find((box) => box !== null);
    (categoryBox ?? searchRef.current)?.focus();
  };

  const undo = () => {
    const current = notice?.undo;
    if (!current) return;
    returnFocus(rowIdsOf(current));
    close();
    onUndo(current);
  };

  const keep = () => {
    const current = notice?.undo;
    if (current?.kind === "rows") returnFocus(rowIdsOf(current));
    close();
  };

  // Ctrl+Z / Cmd+Z undoes while an Undo is offered, but never while the user
  // is typing: the search box and a note keep the browser's own undo.
  const undoRef = useRef(undo);
  undoRef.current = undo;
  useEffect(() => {
    if (!notice?.undo) return;
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey)
        return;
      if (event.key.toLowerCase() !== "z" || isTypingIn(event.target)) return;
      event.preventDefault();
      undoRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [notice]);

  return {
    current: notice,
    isHeld,
    show,
    undo,
    keep,
    toastRef,
    holdHandlers: {
      onMouseEnter: () => setHeld(true),
      onMouseLeave: () => setHeld(false),
      onFocus: () => setHeld(true),
      onBlur: () => setHeld(false),
    },
  };
}
