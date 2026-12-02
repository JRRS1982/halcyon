"use client";

import { useEffect, useId, useRef, useState } from "react";
import styled from "styled-components";
import type { CategorySection } from "@/lib/categories/sections";
import { sectionsFor } from "@/lib/categories/sections";
import { appear } from "@/lib/motion";
import { hoverFill } from "@/lib/pointer";
import type { LedgerCategory } from "@/lib/transactions/server";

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
  background: ${({ theme }) => theme.colors.canvas};
  border: 1px solid ${({ theme }) => theme.colors.hairlineStrong};
  border-radius: ${({ theme }) => theme.rounded.sm};
  box-shadow: 0 8px 28px rgba(0, 0, 0, 0.18);
  /* The list shrinks first; only when even the search box and the create
     panel outgrow the room does the popover scroll, so Create stays reachable. */
  overflow: hidden auto;
  ${appear}
`;

const SearchInput = styled.input`
  width: 100%;
  border: none;
  border-bottom: 1px solid ${({ theme }) => theme.colors.fieldBorder};
  padding: ${({ theme }) => theme.spacing.sm}
    ${({ theme }) => theme.spacing.md};
  font-family: ${({ theme }) => theme.typography.bodyMd.family};
  font-size: 13px;
  outline: none;
  flex-shrink: 0;
`;

const List = styled.ul`
  list-style: none;
  margin: 0;
  padding: 0;
  max-height: 260px;
  min-height: 0;
  overflow-y: auto;
`;

const GroupHeading = styled.li`
  padding: ${({ theme }) => theme.spacing.xs}
    ${({ theme }) => theme.spacing.md};
  font-family: ${({ theme }) => theme.typography.bodyMd.family};
  font-size: 11px;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: ${({ theme }) => theme.colors.dim};
  background: ${({ theme }) => theme.colors.canvasSoft};
`;

const Option = styled.li<{ $active?: boolean }>`
  padding: ${({ theme }) => theme.spacing.sm}
    ${({ theme }) => theme.spacing.md};
  font-family: ${({ theme }) => theme.typography.bodyMd.family};
  font-size: 13px;
  color: ${({ theme }) => theme.colors.ink};
  cursor: pointer;
  display: flex;
  justify-content: space-between;
  gap: ${({ theme }) => theme.spacing.sm};
  background: ${({ $active, theme }) =>
    $active ? theme.colors.hover : "transparent"};

  ${hoverFill}
`;

// Names in ink: the group headings already split income, spending and
// transfers, and a column of red expense names read as a column of errors.
const OptionLabel = styled.span`
  color: ${({ theme }) => theme.colors.ink};
`;

const OptionMeta = styled.span`
  color: ${({ theme }) => theme.colors.dim};
  white-space: nowrap;
`;

const CreatePanel = styled.div`
  padding: ${({ theme }) => theme.spacing.md};
  border-top: 1px solid ${({ theme }) => theme.colors.hairline};
  display: grid;
  gap: ${({ theme }) => theme.spacing.sm};
  background: ${({ theme }) => theme.colors.canvasSoft};
  flex-shrink: 0;
`;

const CreateLine = styled.div`
  display: flex;
  gap: ${({ theme }) => theme.spacing.sm};
  align-items: center;
`;

const MiniSelect = styled.select`
  flex: 1;
  padding: ${({ theme }) => theme.spacing.xs}
    ${({ theme }) => theme.spacing.sm};
  border: 1px solid ${({ theme }) => theme.colors.fieldBorder};
  border-radius: ${({ theme }) => theme.rounded.sm};
  font-family: ${({ theme }) => theme.typography.bodyMd.family};
  font-size: 13px;
`;

const CreateButton = styled.button`
  padding: ${({ theme }) => theme.spacing.xs}
    ${({ theme }) => theme.spacing.md};
  border: 1px solid ${({ theme }) => theme.colors.primary};
  border-radius: ${({ theme }) => theme.rounded.sm};
  background: ${({ theme }) => theme.colors.primary};
  color: ${({ theme }) => theme.colors.onPrimary};
  font-family: ${({ theme }) => theme.typography.bodyMd.family};
  font-size: 13px;
  cursor: pointer;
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
  disabled?: boolean;
  // Trigger text when nothing is chosen; defaults to "— Uncategorised —".
  placeholder?: string;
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

// A row the keyboard can land on, in render order. `label`/`meta`
// drive the <Option> below; `run` is what Enter or a click does.
type NavOption = {
  key: string;
  label: React.ReactNode;
  meta?: string;
  run: () => void;
};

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

const byLabel = (a: { label: string }, b: { label: string }) =>
  a.label.localeCompare(b.label);
const byName = (a: { name: string }, b: { name: string }) =>
  a.name.localeCompare(b.name);

export function CategoryCombobox({
  categories,
  transferAccounts,
  value,
  transferAccountId,
  ownAccountId,
  defaultType,
  transfersEnabled,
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
  const [newType, setNewType] = useState<"EXPENSE" | "INCOME">(defaultType);
  const [newSection, setNewSection] = useState<CategorySection | "">("");
  const inputRef = useRef<HTMLInputElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const listboxId = useId();

  const toggleOpen = () => {
    const rect = open ? null : wrapRef.current?.getBoundingClientRect();
    if (rect) setPlacement(anchorAt(rect, sideFor(rect), alignFor(rect)));
    setOpen((o) => !o);
  };

  const current = categories.find((c) => c.id === value) ?? null;
  const transferAccount =
    transferAccounts.find((a) => a.id === transferAccountId) ?? null;
  const trimmed = query.trim();
  const needle = trimmed.toLowerCase();

  const matching = trimmed
    ? categories.filter((c) => c.label.toLowerCase().includes(needle))
    : categories;
  const incomeMatches = matching
    .filter((c) => c.type === "INCOME")
    .sort(byLabel);
  const expenseMatches = matching
    .filter((c) => c.type === "EXPENSE")
    .sort(byLabel);
  const exact = categories.some((c) => c.label.toLowerCase() === needle);
  const canCreate = trimmed.length > 0 && !exact;

  // Transfer targets exclude the transaction's own account.
  const transferable = transfersEnabled
    ? transferAccounts.filter((a) => a.id !== ownAccountId).sort(byName)
    : [];
  const accountMatches = trimmed
    ? transferable.filter((a) => a.name.toLowerCase().includes(needle))
    : transferable;
  // Split on kind, not re-derived: every account in accountMatches lands in
  // exactly one of these two, so nothing is dropped. LIABILITY accounts are
  // repayments; everything else — every ASSET, current/checking accounts
  // included — is a Transfer, matching the single group's pre-split
  // behaviour.
  const liabilityMatches = accountMatches.filter((a) => a.kind === "LIABILITY");
  const assetMatches = accountMatches.filter((a) => a.kind !== "LIABILITY");
  const accountExact = transferable.some(
    (a) => a.name.toLowerCase() === needle,
  );
  const canCreateAccount =
    transfersEnabled && trimmed.length > 0 && !accountExact;

  const sectionOptions = sectionsFor(newType);

  // Focus without the browser's own scroll: the popover is already on screen,
  // its list shortened to the room it has.
  useEffect(() => {
    if (!open) return;
    inputRef.current?.focus({ preventScroll: true });
  }, [open]);

  // A fixed popover stays put while the page or the ledger pans beneath it,
  // so it re-anchors to the trigger on every scroll and resize, keeping the
  // side and edge it opened on, and closes once the trigger is out of sight.
  // Its own list scrolling moves nothing, so those events are skipped.
  useEffect(() => {
    if (!open) return;
    const place = (e: Event) => {
      const wrap = wrapRef.current;
      if (!wrap) return;
      if (e.target instanceof Node && popoverRef.current?.contains(e.target))
        return;
      if (isOutOfSight(wrap)) {
        setOpen(false);
        setQuery("");
        setActiveIndex(-1);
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
  }, [open]);

  // Keep the highlighted option visible as arrow keys move it.
  useEffect(() => {
    if (activeIndex < 0) return;
    document
      .getElementById(`${listboxId}-opt-${activeIndex}`)
      ?.scrollIntoView?.({ block: "nearest" });
  }, [activeIndex, listboxId]);

  const close = () => {
    setOpen(false);
    setQuery("");
    setActiveIndex(-1);
  };

  const choose = (categoryId: string | null) => {
    onSelect(categoryId);
    close();
  };

  const chooseAccount = (accountId: string) => {
    onTransfer(accountId);
    close();
  };

  // Sign decides the direction word: an outflow is a transfer "to" the other
  // account, an inflow is a transfer "from" it.
  const transferWord = defaultType === "EXPENSE" ? "to" : "from";

  // One flat list: clear, then the three colour-coded groups, each
  // alphabetical, plus the inline create-account row when nothing matches.
  const groups: { heading: string | null; options: NavOption[] }[] = [
    {
      heading: null,
      options:
        value !== null || alwaysClearable
          ? [
              {
                key: "__clear__",
                label: <span>— Uncategorised —</span>,
                run: () => choose(null),
              },
            ]
          : [],
    },
    {
      heading: "Income",
      options: incomeMatches.map((c) => ({
        key: c.id,
        label: <OptionLabel>{c.label}</OptionLabel>,
        meta: c.section,
        run: () => choose(c.id),
      })),
    },
    {
      heading: "Expenses",
      options: expenseMatches.map((c) => ({
        key: c.id,
        label: <OptionLabel>{c.label}</OptionLabel>,
        meta: c.section,
        run: () => choose(c.id),
      })),
    },
    {
      heading: "Transfers and saving",
      options: [
        ...assetMatches.map((a) => ({
          key: a.id,
          label: <OptionLabel>{a.name}</OptionLabel>,
          meta: `transfer ${transferWord}`,
          run: () => chooseAccount(a.id),
        })),
        ...(canCreateAccount
          ? [
              {
                key: "__new_account__",
                label: <OptionLabel>＋ New account “{trimmed}”</OptionLabel>,
                meta: `transfer ${transferWord}`,
                run: () => {
                  onCreateAccount(trimmed);
                  close();
                },
              },
            ]
          : []),
      ],
    },
    {
      heading: "Debt payments",
      options: liabilityMatches.map((a) => ({
        key: a.id,
        label: <OptionLabel>{a.name}</OptionLabel>,
        meta: "repay",
        run: () => chooseAccount(a.id),
      })),
    },
  ];
  const navOptions = groups.flatMap((g) => g.options);
  const nothingMatches = navOptions.length === 0;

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
        active.run();
        return;
      }
      // No highlight: a typed query commits its first match — categories
      // before transfer accounts — otherwise the popup just closes.
      const first = incomeMatches[0] ?? expenseMatches[0];
      if (trimmed && first) {
        choose(first.id);
        return;
      }
      if (trimmed && accountMatches[0]) {
        chooseAccount(accountMatches[0].id);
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

  const startCreate = () => {
    setNewType(defaultType);
    setNewSection(sectionsFor(defaultType)[0].value);
  };

  const submitCreate = () => {
    const section = newSection || sectionsFor(newType)[0].value;
    onCreate({ label: trimmed, type: newType, section });
    close();
  };

  // Options are rendered per group but keyboard-indexed across the whole
  // list, so ids must advance with a running offset.
  let renderedIndex = -1;

  return (
    <Wrap
      ref={wrapRef}
      $fill={fill}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) close();
      }}
    >
      <Trigger
        type="button"
        $fill={fill}
        disabled={disabled}
        aria-label={triggerLabel}
        onClick={toggleOpen}
      >
        {current ? (
          <>
            {current.label} <Muted>· {current.section}</Muted>
          </>
        ) : transferAccount ? (
          <>
            <Muted>Transfer {transferWord}</Muted> {transferAccount.name}
          </>
        ) : (
          <Muted>{placeholder}</Muted>
        )}
      </Trigger>

      {open && (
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
        >
          <SearchInput
            ref={inputRef}
            value={query}
            role="combobox"
            aria-expanded={open}
            aria-controls={listboxId}
            aria-autocomplete="list"
            aria-activedescendant={
              activeIndex >= 0 ? `${listboxId}-opt-${activeIndex}` : undefined
            }
            placeholder="Type to search or create…"
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIndex(-1);
              startCreate();
            }}
            onKeyDown={onSearchKeyDown}
          />

          <List id={listboxId} role="listbox">
            {groups.map((group) => {
              if (group.options.length === 0) return null;
              return (
                <li
                  key={group.heading ?? "__top__"}
                  role={group.heading ? "group" : "presentation"}
                  aria-label={group.heading ?? undefined}
                >
                  <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
                    {group.heading && (
                      <GroupHeading role="presentation">
                        {group.heading}
                      </GroupHeading>
                    )}
                    {group.options.map((option) => {
                      renderedIndex += 1;
                      const index = renderedIndex;
                      return (
                        <Option
                          key={option.key}
                          id={`${listboxId}-opt-${index}`}
                          role="option"
                          aria-selected={activeIndex === index}
                          $active={activeIndex === index}
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={option.run}
                        >
                          {option.label}
                          {option.meta && (
                            <OptionMeta>{option.meta}</OptionMeta>
                          )}
                        </Option>
                      );
                    })}
                  </ul>
                </li>
              );
            })}
            {nothingMatches && !canCreate && (
              <Option as="li" style={{ cursor: "default" }}>
                <Muted>No matches</Muted>
              </Option>
            )}
          </List>

          {canCreate && (
            <CreatePanel>
              <span style={{ fontSize: 13 }}>
                Create <strong>“{trimmed}”</strong> in:
              </span>
              <CreateLine>
                <MiniSelect
                  value={newType}
                  onChange={(e) => {
                    const t = e.target.value as "EXPENSE" | "INCOME";
                    setNewType(t);
                    setNewSection(sectionsFor(t)[0].value);
                  }}
                >
                  <option value="EXPENSE">Expense</option>
                  <option value="INCOME">Income</option>
                </MiniSelect>
                <MiniSelect
                  value={newSection}
                  onChange={(e) =>
                    setNewSection(e.target.value as CategorySection)
                  }
                >
                  {sectionOptions.map((s) => (
                    <option key={s.value} value={s.value}>
                      {s.label}
                    </option>
                  ))}
                </MiniSelect>
              </CreateLine>
              <CreateButton
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={submitCreate}
              >
                Create &amp; assign
              </CreateButton>
            </CreatePanel>
          )}
        </Popover>
      )}
    </Wrap>
  );
}
