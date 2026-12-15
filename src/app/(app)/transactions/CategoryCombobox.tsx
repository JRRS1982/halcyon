"use client";

import {
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import styled, { css } from "styled-components";
import { CategoryDot } from "@/components/ui/CategoryDot";
import {
  sectionColorForLabel,
  TRANSFER_COLOR,
} from "@/lib/categories/sectionColor";
import type { CategorySection } from "@/lib/categories/sections";
import { appear } from "@/lib/motion";
import { hoverFill } from "@/lib/pointer";
import type { LedgerCategory } from "@/lib/transactions/categories";
import {
  canCreateCategory,
  type PickerHint,
  type PickerOption,
  pickerGroups,
} from "@/lib/transactions/picker";
import { PHONE_QUERY, PickerPanel } from "./PickerPanel";

// $fill: the picker takes the whole width of its slot and the size of a
// form field, for the controls card, where it stands in for the search box.
// In a table cell it stays compact.
const Wrap = styled.div<{ $fill?: boolean }>`
  position: relative;
  display: ${({ $fill }) => ($fill ? "block" : "inline-block")};
  min-width: 200px;
`;

const Trigger = styled.button<{ $fill?: boolean }>`
  width: 100%;
  text-align: left;
  padding: ${({ theme, $fill }) =>
    $fill
      ? `${theme.spacing.sm} ${theme.spacing.md}`
      : `${theme.spacing.xs} ${theme.spacing.sm}`};
  border: 1px solid ${({ theme }) => theme.colors.fieldBorder};
  border-radius: ${({ theme }) => theme.rounded.sm};
  background: ${({ theme }) => theme.colors.field};
  color: ${({ theme }) => theme.colors.ink};
  font-family: ${({ theme }) => theme.typography.bodyMd.family};
  font-size: 13px;
  cursor: pointer;

  &:disabled {
    cursor: default;
    color: ${({ theme }) => theme.colors.dim};
  }
`;

const Muted = styled.span`
  color: ${({ theme }) => theme.colors.dim};
`;

// Anchored under the trigger, flipping to the trigger's right edge when a
// left-anchored popover would poke past the viewport — otherwise the browser
// scrolls the whole page sideways to reach the focused search input (a 280px
// popover on a 375px phone did exactly that from the bulk bar). Width is
// clamped so it fits even when neither anchor has 280px of room.
const POPOVER_WIDTH = 280;
// Roughly the open popover's height: the search box plus a full list. A row
// near the foot of the window has less than this beneath it, so the popover
// opens above instead of below the fold.
const POPOVER_HEIGHT = 320;

// Space between the trigger and the popover, and kept clear at the window edge.
const GAP = 2;
const EDGE = 8;
// The search box plus the create panel. The side chosen at open is kept while
// the page scrolls, unless it shrinks below this and the other side has more.
const MIN_ROOM = 160;

type Side = "below" | "above";
type Align = "left" | "right";

// Viewport coordinates: `inset` is the distance from the window edge named by
// `align`, `offset` from the one named by `side`, and `room` the height the
// popover may take on that side before it meets the window edge.
type Placement = {
  align: Align;
  side: Side;
  inset: number;
  offset: number;
  room: number;
};

// Fixed, not absolute: the ledger's table sits in a sideways scroller, and an
// element that clips sideways clips vertically too, so an absolute popover
// opening upward from a row near the top of it lost its search box and first
// options under the controls card above. Fixed escapes every scroller.
const Popover = styled.div`
  position: fixed;
  z-index: 30;
  display: flex;
  flex-direction: column;
  width: min(${POPOVER_WIDTH}px, calc(100vw - 24px));
  background: ${({ theme }) => theme.colors.overlay};
  border: 1px solid ${({ theme }) => theme.colors.hairlineStrong};
  border-radius: ${({ theme }) => theme.rounded.sm};
  box-shadow: 0 8px 28px rgba(0, 0, 0, 0.18);
  /* The list shrinks first; only when even the search box and the create
     choice outgrow the room does the popover scroll, so Create stays reachable. */
  overflow: hidden auto;
  ${appear}
`;

// $touch: the phone panel's sizes. 16px text stops iOS zooming into the
// search, and 44px rows are what a thumb needs.
const SearchInput = styled.input<{ $touch: boolean }>`
  width: 100%;
  border: none;
  border-bottom: 1px solid ${({ theme }) => theme.colors.fieldBorder};
  padding: ${({ theme }) => theme.spacing.sm}
    ${({ theme }) => theme.spacing.md};
  background: ${({ theme }) => theme.colors.field};
  color: ${({ theme }) => theme.colors.ink};
  font-family: ${({ theme }) => theme.typography.bodyMd.family};
  font-size: 13px;
  outline: none;
  flex-shrink: 0;

  ${({ $touch }) =>
    $touch &&
    css`
      min-height: 44px;
      font-size: 16px;
    `}
`;

const List = styled.ul<{ $touch: boolean }>`
  list-style: none;
  margin: 0;
  padding: 0;
  max-height: ${({ $touch }) => ($touch ? "none" : "260px")};
  min-height: 0;
  flex: ${({ $touch }) => ($touch ? "1 1 auto" : "0 1 auto")};
  overflow-y: auto;
  overscroll-behavior: contain;
`;

const GroupHeading = styled.li`
  padding: ${({ theme }) => theme.spacing.sm} ${({ theme }) => theme.spacing.md}
    ${({ theme }) => theme.spacing.xs};
  font-family: ${({ theme }) => theme.typography.bodyMd.family};
  font-size: 11px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: ${({ theme }) => theme.colors.dim};
`;

const Option = styled.li<{ $active?: boolean; $touch: boolean }>`
  padding: ${({ theme }) => theme.spacing.sm}
    ${({ theme }) => theme.spacing.md};
  font-family: ${({ theme }) => theme.typography.bodyMd.family};
  font-size: ${({ $touch }) => ($touch ? "16px" : "13px")};
  min-height: ${({ $touch }) => ($touch ? "44px" : "0")};
  color: ${({ theme }) => theme.colors.ink};
  cursor: pointer;
  display: flex;
  align-items: center;
  gap: ${({ theme }) => theme.spacing.sm};
  background: ${({ $active, theme }) =>
    $active ? theme.colors.hover : "transparent"};

  ${hoverFill}
`;

// Every row keeps the tick's room, so names line up whether ticked or not.
const Tick = styled.span`
  flex: none;
  width: 1em;
  color: ${({ theme }) => theme.colors.positive};
  font-weight: 700;
`;

// Names in ink: the group headings already split income, spending and
// transfers, and a column of red expense names read as a column of errors.
const OptionLabel = styled.span`
  color: ${({ theme }) => theme.colors.ink};
`;

const OptionMeta = styled.span<{ $isReason?: boolean }>`
  margin-left: auto;
  font-size: 12px;
  color: ${({ $isReason, theme }) =>
    $isReason ? theme.colors.positive : theme.colors.dim};
  white-space: nowrap;
`;

const CreateLabel = styled.span`
  color: ${({ theme }) => theme.colors.primary};
  font-weight: 600;
`;

const CreateChoice = styled.div`
  padding: ${({ theme }) => theme.spacing.sm} ${({ theme }) => theme.spacing.md};
  border-top: 1px solid ${({ theme }) => theme.colors.hairline};
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: ${({ theme }) => theme.spacing.sm};
  font-family: ${({ theme }) => theme.typography.bodyMd.family};
  font-size: 13px;
  color: ${({ theme }) => theme.colors.body};
  flex-shrink: 0;
`;

const ChoiceButton = styled.button<{ $touch: boolean }>`
  min-height: ${({ $touch }) => ($touch ? "44px" : "30px")};
  padding: 0 ${({ theme }) => theme.spacing.md};
  border: 1px solid ${({ theme }) => theme.colors.primary};
  border-radius: ${({ theme }) => theme.rounded.sm};
  background: transparent;
  color: ${({ theme }) => theme.colors.primary};
  font-family: ${({ theme }) => theme.typography.bodyMd.family};
  font-size: ${({ $touch }) => ($touch ? "15px" : "13px")};
  font-weight: 600;
  cursor: pointer;

  ${hoverFill}
`;

export type NewCategoryInput = {
  label: string;
  type: "EXPENSE" | "INCOME";
  section: CategorySection;
};

export type LedgerAccount = {
  id: string;
  name: string;
  kind: "ASSET" | "LIABILITY";
  // Present for completeness only — never gated on. A mortgage you don't
  // import statements from must still be a valid transfer/repayment target,
  // so the picker deliberately ignores this field.
  canImportTransactions?: boolean;
};

type Props = {
  categories: LedgerCategory[];
  // The full, unfiltered account list — not gated by canImportTransactions.
  // These are transfer targets, so an account excluded from the import
  // picker (e.g. a mortgage) must still show up here.
  transferAccounts: LedgerAccount[];
  value: string | null;
  transferAccountId: string | null;
  // Account(s) the shown transaction(s) belong to; excluded as transfer
  // targets for a single row, kept but skipped server-side for bulk.
  ownAccountId: string;
  defaultType: "EXPENSE" | "INCOME";
  transfersEnabled: boolean;
  // What is being categorised, for the phone panel's title:
  // "Category for <subject>".
  subject: string;
  // The category this row's merchant was filed under last time, if any.
  suggestion?: PickerHint | null;
  // The categories the user picked most recently, newest first.
  recentIds?: string[];
  disabled?: boolean;
  // Shown in the trigger when nothing is chosen; defaults to
  // "— Uncategorised —".
  placeholder?: ReactNode;
  // Full width at form-field size, rather than compact for a table cell.
  fill?: boolean;
  // Offer the "— Uncategorised —" clear option even when value is null (the
  // bulk bar always shows it: a mixed selection can still be cleared).
  alwaysClearable?: boolean;
  // Accessible name for the trigger button (e.g. the bulk bar's purpose).
  triggerLabel?: string;
  onSelect: (categoryId: string | null) => void;
  onCreate: (input: NewCategoryInput) => void;
  onTransfer: (accountId: string) => void;
  onCreateAccount: (name: string) => void;
};

// Where a category made from the picker lands. The picker asks only spending
// or income; the section can be changed in Settings, and these are the
// sections a one-off new category most often belongs in.
const NEW_SECTION = { EXPENSE: "VARIABLE", INCOME: "OTHER" } as const;

// A row the keyboard can land on, in render order: an engine option, or the
// Create row listed last while no category has exactly the typed name.
type NavOption = PickerOption | { kind: "create"; key: string };

// The side and edge are chosen once, at open: the trigger can sit anywhere —
// a table cell mid-pan, the controls card — and a popover that flipped while
// the page scrolled under it would jump away mid-gesture. Above only when the
// room beneath is short and there is more room overhead.
function sideFor(rect: DOMRect): Side {
  const below = window.innerHeight - rect.bottom;
  return below < POPOVER_HEIGHT && rect.top > below ? "above" : "below";
}

function alignFor(rect: DOMRect): Align {
  return rect.left + POPOVER_WIDTH > window.innerWidth - 12 ? "right" : "left";
}

/** Where a popover on `side`/`align` sits for a trigger at `rect`, in viewport px. */
function anchorAt(rect: DOMRect, side: Side, align: Align): Placement {
  const { clientWidth, clientHeight } = document.documentElement;
  const roomOn = (s: Side) =>
    (s === "below" ? clientHeight - rect.bottom : rect.top) - GAP - EDGE;
  const other = side === "below" ? "above" : "below";
  const kept =
    roomOn(side) < MIN_ROOM && roomOn(other) > roomOn(side) ? other : side;
  return {
    align,
    side: kept,
    inset: Math.max(
      EDGE,
      align === "left" ? rect.left : clientWidth - rect.right,
    ),
    offset:
      kept === "below" ? rect.bottom + GAP : clientHeight - rect.top + GAP,
    room: Math.max(0, roomOn(kept)),
  };
}

// True once nothing of the trigger is left to see: it has scrolled out of the
// window, or out of a scroller that clips it, such as the ledger's pan.
function isOutOfSight(el: HTMLElement): boolean {
  const r = el.getBoundingClientRect();
  let top = 0;
  let left = 0;
  let bottom = window.innerHeight;
  let right = window.innerWidth;
  for (let a = el.parentElement; a; a = a.parentElement) {
    const { overflowX, overflowY } = getComputedStyle(a);
    if (overflowX === "visible" && overflowY === "visible") continue;
    const c = a.getBoundingClientRect();
    top = Math.max(top, c.top);
    left = Math.max(left, c.left);
    bottom = Math.min(bottom, c.bottom);
    right = Math.min(right, c.right);
  }
  return (
    r.bottom <= top || r.top >= bottom || r.right <= left || r.left >= right
  );
}

const samePlacement = (a: Placement, b: Placement) =>
  a.side === b.side &&
  a.align === b.align &&
  a.inset === b.inset &&
  a.offset === b.offset &&
  a.room === b.room;

const isPhone = () =>
  typeof window.matchMedia === "function" &&
  window.matchMedia(PHONE_QUERY).matches;

export function CategoryCombobox({
  categories,
  transferAccounts,
  value,
  transferAccountId,
  ownAccountId,
  defaultType,
  transfersEnabled,
  subject,
  suggestion = null,
  recentIds = [],
  disabled,
  placeholder = "— Uncategorised —",
  fill = false,
  alwaysClearable = false,
  triggerLabel,
  onSelect,
  onCreate,
  onTransfer,
  onCreateAccount,
}: Props) {
  const [open, setOpen] = useState(false);
  // The phone panel or the popover, decided at open.
  const [isPanel, setIsPanel] = useState(false);
  const [placement, setPlacement] = useState<Placement>({
    align: "left",
    side: "below",
    inset: 0,
    offset: 0,
    room: POPOVER_HEIGHT,
  });
  const [query, setQuery] = useState("");
  // Index into the keyboard-navigable options below; -1 means none highlighted.
  const [activeIndex, setActiveIndex] = useState(-1);
  // The Create row was chosen: asking what the new name is.
  const [isCreating, setIsCreating] = useState(false);
  const [today] = useState(() => new Date());
  const inputRef = useRef<HTMLInputElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const choiceRef = useRef<HTMLButtonElement>(null);
  const listboxId = useId();

  const reset = useCallback(() => {
    setOpen(false);
    setQuery("");
    setActiveIndex(-1);
    setIsCreating(false);
  }, []);

  // Closing by a choice, Esc or Cancel hands focus back to the trigger, so a
  // keyboard user carries on from the row rather than from the top of the page.
  const close = () => {
    reset();
    triggerRef.current?.focus({ preventScroll: true });
  };

  const toggleOpen = () => {
    if (open) {
      close();
      return;
    }
    const phone = isPhone();
    setIsPanel(phone);
    const rect = phone ? null : wrapRef.current?.getBoundingClientRect();
    if (rect) setPlacement(anchorAt(rect, sideFor(rect), alignFor(rect)));
    setOpen(true);
  };

  const current = categories.find((c) => c.id === value) ?? null;
  const transferAccount =
    transferAccounts.find((a) => a.id === transferAccountId) ?? null;
  const trimmed = query.trim();
  const direction = defaultType === "EXPENSE" ? "out" : "in";

  // Transfer targets exclude the transaction's own account.
  const groups = pickerGroups({
    categories,
    accounts: transfersEnabled
      ? transferAccounts.filter((a) => a.id !== ownAccountId)
      : [],
    direction,
    query,
    value,
    transferAccountId,
    isClearable: value !== null || alwaysClearable,
    suggestion,
    recentIds,
    today,
  });
  const canCreate = canCreateCategory(categories, query);
  const needle = trimmed.toLowerCase();
  const isAccountName = transferAccounts.some(
    (a) => a.name.toLowerCase() === needle,
  );
  const navGroups: { heading: string | null; options: NavOption[] }[] = [
    ...groups,
    ...(canCreate
      ? [
          {
            heading: null,
            options: [{ kind: "create", key: "create" } as const],
          },
        ]
      : []),
  ];
  const navOptions = navGroups.flatMap((g) => g.options);

  // Focus without the browser's own scroll: the popover is already on screen,
  // its list shortened to the room it has.
  useEffect(() => {
    if (!open) return;
    inputRef.current?.focus({ preventScroll: true });
  }, [open]);

  useEffect(() => {
    if (isCreating) choiceRef.current?.focus();
  }, [isCreating]);

  // A fixed popover stays put while the page or the ledger pans beneath it,
  // so it re-anchors to the trigger on every scroll and resize, keeping the
  // side and edge it opened on, and closes once the trigger is out of sight.
  // Its own list scrolling moves nothing, so those events are skipped. The
  // phone panel sits at the foot of the screen whatever scrolls.
  useEffect(() => {
    if (!open || isPanel) return;
    const place = (e: Event) => {
      const wrap = wrapRef.current;
      if (!wrap) return;
      if (e.target instanceof Node && popoverRef.current?.contains(e.target))
        return;
      if (isOutOfSight(wrap)) {
        reset();
        return;
      }
      const rect = wrap.getBoundingClientRect();
      setPlacement((cur) => {
        const next = anchorAt(rect, cur.side, cur.align);
        return samePlacement(cur, next) ? cur : next;
      });
    };
    window.addEventListener("scroll", place, { capture: true, passive: true });
    window.addEventListener("resize", place);
    return () => {
      window.removeEventListener("scroll", place, { capture: true });
      window.removeEventListener("resize", place);
    };
  }, [open, isPanel, reset]);

  // Keep the highlighted option visible as arrow keys move it.
  useEffect(() => {
    if (activeIndex < 0) return;
    document
      .getElementById(`${listboxId}-opt-${activeIndex}`)
      ?.scrollIntoView?.({ block: "nearest" });
  }, [activeIndex, listboxId]);

  const run = (option: NavOption) => {
    if (option.kind === "create") {
      setIsCreating(true);
      return;
    }
    if (option.kind === "clear") onSelect(null);
    else if (option.kind === "category") onSelect(option.id);
    else onTransfer(option.id);
    close();
  };

  const create = (kind: "EXPENSE" | "INCOME" | "ACCOUNT") => {
    if (kind === "ACCOUNT") onCreateAccount(trimmed);
    else onCreate({ label: trimmed, type: kind, section: NEW_SECTION[kind] });
    close();
  };

  const onSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (navOptions.length === 0) return;
      const delta = e.key === "ArrowDown" ? 1 : -1;
      setActiveIndex((i) => {
        if (i === -1) return delta === 1 ? 0 : navOptions.length - 1;
        return (i + delta + navOptions.length) % navOptions.length;
      });
      return;
    }
    if (e.key === "Enter") {
      e.preventDefault();
      const active = navOptions[activeIndex];
      if (active) {
        run(active);
        return;
      }
      // No highlight: only an exact name files the row. A new name beside a
      // partial match ("Gas" by "Gas & electric") asks what to create rather
      // than quietly filing under the near miss.
      const exact = navOptions.filter(
        (o) =>
          (o.kind === "category" || o.kind === "account") &&
          o.label.toLowerCase() === needle,
      );
      const [first, second] = exact;
      // Two of that name, in different sections: highlight the first and leave
      // the choice to the user, whose next Enter takes the highlighted one.
      if (first && second) {
        setActiveIndex(navOptions.indexOf(first));
        return;
      }
      if (first) {
        run(first);
        return;
      }
      if (canCreate) {
        setIsCreating(true);
        return;
      }
      close();
      return;
    }
    if (e.key === "Escape") {
      e.preventDefault();
      close();
    }
  };

  // Options are rendered per group but keyboard-indexed across the whole
  // list, so ids must advance with a running offset.
  let renderedIndex = -1;
  const label = (option: NavOption) => {
    if (option.kind === "create")
      return <CreateLabel>＋ Create “{trimmed}”…</CreateLabel>;
    if (option.kind === "clear") return <span>— Uncategorised —</span>;
    return <OptionLabel>{option.label}</OptionLabel>;
  };

  const body = (
    <>
      <SearchInput
        ref={inputRef}
        $touch={isPanel}
        value={query}
        role="combobox"
        aria-label="Search categories"
        aria-expanded={open}
        aria-controls={listboxId}
        aria-autocomplete="list"
        aria-activedescendant={
          activeIndex >= 0 ? `${listboxId}-opt-${activeIndex}` : undefined
        }
        placeholder="Search or create…"
        onChange={(e) => {
          setQuery(e.target.value);
          setActiveIndex(-1);
          setIsCreating(false);
        }}
        onKeyDown={onSearchKeyDown}
      />

      <List id={listboxId} role="listbox" $touch={isPanel}>
        {navGroups.map((group, g) => (
          <li
            key={group.heading ?? `__top${g}__`}
            role={group.heading ? "group" : "presentation"}
            aria-label={group.heading ?? undefined}
          >
            <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
              {group.heading && (
                <GroupHeading role="presentation">{group.heading}</GroupHeading>
              )}
              {group.options.map((option) => {
                renderedIndex += 1;
                const index = renderedIndex;
                const isCurrent =
                  (option.kind === "category" || option.kind === "account") &&
                  option.isCurrent;
                const meta =
                  option.kind === "category" || option.kind === "account"
                    ? option.meta
                    : undefined;
                return (
                  <Option
                    key={option.key}
                    id={`${listboxId}-opt-${index}`}
                    role="option"
                    aria-selected={isCurrent}
                    data-active={activeIndex === index || undefined}
                    $active={activeIndex === index}
                    $touch={isPanel}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => run(option)}
                  >
                    <Tick aria-hidden="true">{isCurrent ? "✓" : ""}</Tick>
                    {label(option)}
                    {meta && (
                      <OptionMeta $isReason={group.heading === "Suggested"}>
                        {meta}
                      </OptionMeta>
                    )}
                  </Option>
                );
              })}
            </ul>
          </li>
        ))}
      </List>

      {isCreating && (
        <CreateChoice>
          <span>“{trimmed}” is a…</span>
          <ChoiceButton
            ref={choiceRef}
            type="button"
            $touch={isPanel}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => create("EXPENSE")}
          >
            Spending category
          </ChoiceButton>
          <ChoiceButton
            type="button"
            $touch={isPanel}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => create("INCOME")}
          >
            Income category
          </ChoiceButton>
          {transfersEnabled && !isAccountName && (
            <ChoiceButton
              type="button"
              $touch={isPanel}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => create("ACCOUNT")}
            >
              Account
            </ChoiceButton>
          )}
        </CreateChoice>
      )}
    </>
  );

  return (
    <Wrap
      ref={wrapRef}
      $fill={fill}
      onBlur={(e) => {
        // The phone panel is modal and closes only on its own gestures.
        if (isPanel) return;
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) reset();
      }}
    >
      <Trigger
        ref={triggerRef}
        type="button"
        $fill={fill}
        disabled={disabled}
        aria-label={triggerLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={toggleOpen}
      >
        {current ? (
          <>
            <CategoryDot
              $color={sectionColorForLabel(current.section) ?? TRANSFER_COLOR}
            />
            {current.label} <Muted>· {current.section}</Muted>
          </>
        ) : transferAccount ? (
          <>
            <CategoryDot $color={TRANSFER_COLOR} />
            <Muted>Transfer {direction === "out" ? "to" : "from"}</Muted>{" "}
            {transferAccount.name}
          </>
        ) : (
          <Muted>{placeholder}</Muted>
        )}
      </Trigger>

      {open && isPanel && (
        <PickerPanel title={`Category for ${subject}`} onClose={close}>
          {body}
        </PickerPanel>
      )}
      {open && !isPanel && (
        <Popover
          ref={popoverRef}
          style={{
            [placement.align]: placement.inset,
            [placement.side === "below" ? "top" : "bottom"]: placement.offset,
            maxHeight: placement.room,
          }}
          data-align={placement.align}
          data-side={placement.side}
          data-testid="combobox-popover"
          onKeyDown={(e) => {
            // Esc from the Create choice; the search box handles its own.
            if (e.key !== "Escape" || e.defaultPrevented) return;
            e.preventDefault();
            close();
          }}
        >
          {body}
        </Popover>
      )}
    </Wrap>
  );
}
