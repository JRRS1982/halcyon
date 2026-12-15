// The ledger's controls card: everything that acts on the table, inside one
// bounded surface so the table below reads as a separate thing.
//
// The card is contextual. With nothing selected it filters and searches. With
// a selection, the search box *becomes* the categorize box — once rows are
// selected you have already found them, so the input's job changes — and the
// selection-only actions appear rather than sitting greyed out waiting.
//
// This replaced a permanently-mounted, mostly-inert bulk bar that existed only
// to stop the table jumping when it mounted. A card that is always present
// solves that jump without the dead row.
"use client";

import { type ReactNode, type RefObject, useLayoutEffect, useRef } from "react";
import styled from "styled-components";
import { Button } from "@/components/ui/Button";
import { hoverFill, reach } from "@/lib/pointer";
import type { ActiveFilter } from "@/lib/transactions/activeFilters";
import type {
  QuickFilterKey,
  QuickFilterView,
} from "@/lib/transactions/quickFilters";

// No top padding: the section head above already opens the space.
const Card = styled.section`
  display: grid;
  gap: ${({ theme }) => theme.spacing.md};
  padding: 0 0 ${({ theme }) => theme.spacing.md};
`;

const Row = styled.div`
  display: flex;
  align-items: center;
  gap: ${({ theme }) => theme.spacing.md};
  flex-wrap: wrap;
`;

// Holds the search box and the categorize box in turn. Fixed flex so the card
// does not resize as one replaces the other.
const Slot = styled.div`
  flex: 1;
  min-width: 200px;
`;

const SelectionCount = styled.span`
  font-family: ${({ theme }) => theme.typography.kicker.family};
  font-size: ${({ theme }) => theme.typography.kicker.size};
  font-weight: ${({ theme }) => theme.typography.kicker.weight};
  letter-spacing: ${({ theme }) => theme.typography.kicker.letterSpacing};
  text-transform: uppercase;
  color: ${({ theme }) => theme.colors.ink};
  white-space: nowrap;
`;

const FilterButton = styled.button`
  display: inline-flex;
  align-items: center;
  gap: ${({ theme }) => theme.spacing.sm};
  padding: ${({ theme }) => theme.spacing.sm}
    ${({ theme }) => theme.spacing.md};
  /* Claret: the accent marks where to look, and the filters are how the
     ledger is narrowed to what needs attention. */
  border: 1px solid ${({ theme }) => theme.colors.accent};
  border-radius: ${({ theme }) => theme.rounded.sm};
  background: ${({ theme }) => theme.colors.canvasSoft};
  color: ${({ theme }) => theme.colors.accent};
  font-family: ${({ theme }) => theme.typography.control.family};
  font-size: ${({ theme }) => theme.typography.control.size};
  font-weight: ${({ theme }) => theme.typography.control.weight};
  cursor: pointer;
  white-space: nowrap;

  ${hoverFill}
`;

// The count of active filters. The drawer hides its own state once closed, so
// without this the only clue the ledger is filtered would be the chips below.
const FilterBadge = styled.span`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 18px;
  height: 18px;
  padding: 0 5px;
  border-radius: ${({ theme }) => theme.rounded.full};
  background: ${({ theme }) => theme.colors.accent};
  color: ${({ theme }) => theme.colors.canvas};
  font-size: 11px;
  line-height: 1;
`;

// The "Show" strip: one-click shortcuts to drawer filters, on a line of their
// own under the search so adding one never reflows the controls row. One line
// always: on a phone it scrolls sideways inside itself rather than wrapping or
// pushing the page wider. While rows are selected it is hidden but keeps its
// height, so the table below does not move.
const Strip = styled.div`
  display: flex;
  align-items: center;
  gap: ${({ theme }) => theme.spacing.sm};
  min-width: 0;
  overflow-x: auto;
  /* Room for the focus ring, which the scroller would otherwise clip. */
  padding: 3px 2px 4px;
  scrollbar-width: thin;

  &[inert] {
    visibility: hidden;
  }
`;

const StripLabel = styled.span`
  flex: none;
  font-family: ${({ theme }) => theme.typography.kicker.family};
  font-size: ${({ theme }) => theme.typography.kicker.size};
  font-weight: ${({ theme }) => theme.typography.kicker.weight};
  letter-spacing: ${({ theme }) => theme.typography.kicker.letterSpacing};
  text-transform: uppercase;
  color: ${({ theme }) => theme.colors.dim};
`;

// Pressed, a pill fills with the accent and gains a tick, so the ledger reads
// as narrowed at a glance; its chip still appears below.
const Pill = styled.button`
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 34px;
  padding: 0 ${({ theme }) => theme.spacing.md};
  /* fieldBorder, as the search box: a control's edge needs 3:1. */
  border: 1px solid ${({ theme }) => theme.colors.fieldBorder};
  border-radius: ${({ theme }) => theme.rounded.full};
  background: transparent;
  color: ${({ theme }) => theme.colors.ink};
  font-family: ${({ theme }) => theme.typography.control.family};
  font-size: ${({ theme }) => theme.typography.control.size};
  font-weight: ${({ theme }) => theme.typography.control.weight};
  cursor: pointer;
  white-space: nowrap;

  ${hoverFill}

  /* Doubled class to outrank hoverFill: a pressed pill keeps its fill under
     the pointer rather than turning pale behind canvas-coloured text. */
  &&[aria-pressed="true"] {
    border-color: ${({ theme }) => theme.colors.accent};
    background: ${({ theme }) => theme.colors.accent};
    color: ${({ theme }) => theme.colors.canvas};
  }
`;

const PillCount = styled.span`
  padding: 1px 7px;
  border-radius: ${({ theme }) => theme.rounded.full};
  background: ${({ theme }) => theme.colors.canvasSoft};
  color: ${({ theme }) => theme.colors.accent};
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  line-height: 1.4;

  [aria-pressed="true"] > & {
    background: ${({ theme }) => theme.colors.canvas};
  }
`;

const Search = styled.input`
  width: 100%;
  padding: ${({ theme }) => theme.spacing.sm}
    ${({ theme }) => theme.spacing.md};
  border: 1px solid ${({ theme }) => theme.colors.fieldBorder};
  border-radius: ${({ theme }) => theme.rounded.sm};
  font-family: ${({ theme }) => theme.typography.bodyMd.family};
  font-size: 13px;
`;

const ChipRow = styled.ul`
  display: flex;
  flex-wrap: wrap;
  gap: ${({ theme }) => theme.spacing.sm};
  margin: 0;
  padding: 0;
  list-style: none;
`;

const Chip = styled.li`
  display: inline-flex;
  align-items: center;
  gap: ${({ theme }) => theme.spacing.xs};
  padding: ${({ theme }) => theme.spacing.xs}
    ${({ theme }) => theme.spacing.sm};
  border: 1px solid ${({ theme }) => theme.colors.hairline};
  border-radius: ${({ theme }) => theme.rounded.full};
  background: ${({ theme }) => theme.colors.canvasSoft};
  font-family: ${({ theme }) => theme.typography.bodyMd.family};
  font-size: 12px;
  color: ${({ theme }) => theme.colors.body};
`;

const ChipRemove = styled.button`
  border: 0;
  background: transparent;
  padding: 0 2px;
  line-height: 1;
  font-size: 14px;
  color: ${({ theme }) => theme.colors.dim};
  cursor: pointer;

  &:hover {
    color: ${({ theme }) => theme.colors.ink};
  }

  ${reach}
`;

// On a phone the strip is wider than the screen and scrolls sideways, so a lit
// pill could sit out of sight — and a lit pill is the only sign its filter is
// on. Scrolls the strip so its lit pills show: all of them when they fit,
// otherwise the first.
function revealLitPills(strip: HTMLElement) {
  const lit = strip.querySelectorAll('[aria-pressed="true"]');
  const first = lit[0]?.getBoundingClientRect();
  const last = lit[lit.length - 1]?.getBoundingClientRect();
  if (!first || !last) return;
  // Clear of the edge, so a lit pill never sits flush against the clip and
  // reads as cut off.
  const margin = 8;
  const view = strip.getBoundingClientRect();
  const left = view.left + margin;
  const right = view.right - margin;
  const end =
    last.right - first.left <= right - left ? last.right : first.right;
  // Bring the end into view, then make sure that did not push the first out.
  const shift = Math.min(Math.max(end - right, 0), first.left - left);
  strip.scrollLeft += shift;
}

export function LedgerControls({
  search,
  searchRef,
  onSearch,
  chips,
  onClearFilter,
  onOpenFilters,
  quickFilters,
  onToggleQuickFilter,
  selectedCount,
  onClearSelection,
  onDelete,
  reviewAction,
  selectionActions,
  categorizer,
  isDetailsOpen,
  onToggleDetails,
}: {
  search: string;
  searchRef: RefObject<HTMLInputElement | null>;
  onSearch: (value: string) => void;
  chips: ActiveFilter[];
  onClearFilter: (chip: ActiveFilter) => void;
  onOpenFilters: () => void;
  /** One-click shortcuts to drawer filters, the "Show" strip under the
   *  search. */
  quickFilters: QuickFilterView[];
  onToggleQuickFilter: (key: QuickFilterKey) => void;
  selectedCount: number;
  onClearSelection: () => void;
  onDelete: () => void;
  /** A page-level action that reviews the ledger (Approve all), shown after
   *  the search while nothing is selected. */
  reviewAction?: ReactNode;
  /** Actions for the current selection beyond categorise and delete (the
   *  possible-transfers view's pair actions), shown before Delete. */
  selectionActions?: ReactNode;
  /** The bulk CategoryCombobox, rendered into the search box's slot. */
  categorizer: ReactNode;
  /** The strip's Details pill: every row's details card open at once. A view
   *  switch, not a filter, so it narrows nothing and carries no count. */
  isDetailsOpen: boolean;
  onToggleDetails: () => void;
}) {
  const hasSelection = selectedCount > 0;
  // A lit pill is the only sign its filter is on, so the strip steps aside for
  // a selection only when none is lit.
  const isStripHidden =
    hasSelection &&
    !isDetailsOpen &&
    !quickFilters.some((filter) => filter.isPressed);

  const stripRef = useRef<HTMLDivElement>(null);
  const litKeys = [
    ...quickFilters
      .filter((filter) => filter.isPressed)
      .map((filter) => filter.key),
    ...(isDetailsOpen ? ["details"] : []),
  ].join();
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-reveal only when which pills are lit changes, not on every render.
  useLayoutEffect(() => {
    if (stripRef.current) revealLitPills(stripRef.current);
  }, [litKeys]);

  return (
    <Card aria-label="Ledger controls">
      <Row>
        {hasSelection ? (
          <SelectionCount>{selectedCount} selected</SelectionCount>
        ) : (
          <FilterButton
            type="button"
            onClick={onOpenFilters}
            aria-label={
              chips.length > 0 ? `Filters (${chips.length} active)` : "Filters"
            }
          >
            Filters
            {/* aria-hidden: the count is already in the button's label, and
                reading it twice would announce "Filters 2 active 2". */}
            {chips.length > 0 ? (
              <FilterBadge aria-hidden="true">{chips.length}</FilterBadge>
            ) : null}
          </FilterButton>
        )}

        {/* One slot, two jobs. The search input is kept mounted underneath
            rather than swapped out, so a half-typed query survives a stray
            row click and comes back when the selection clears. */}
        <Slot>
          <div hidden={!hasSelection}>{categorizer}</div>
          <Search
            hidden={hasSelection}
            ref={searchRef}
            value={search}
            onChange={(e) => onSearch(e.target.value)}
            placeholder="Search description, note, category or transfer…"
          />
        </Slot>

        {hasSelection ? null : reviewAction}

        {hasSelection ? (
          <>
            {selectionActions}
            <Button variant="destructive" type="button" onClick={onDelete}>
              Delete…
            </Button>
            <Button variant="outline" type="button" onClick={onClearSelection}>
              Clear
            </Button>
          </>
        ) : null}
      </Row>

      <Strip
        ref={stripRef}
        role="group"
        aria-label="Show"
        aria-hidden={isStripHidden || undefined}
        inert={isStripHidden}
      >
        {/* aria-hidden: the group is already named Show. */}
        <StripLabel aria-hidden="true">Show</StripLabel>
        {quickFilters.map((filter) => (
          <Pill
            key={filter.key}
            type="button"
            aria-pressed={filter.isPressed}
            // A constant name: the pressed state is announced from
            // aria-pressed, and the count is read once, not twice.
            aria-label={`${filter.label}, ${filter.countLabel}`}
            onClick={() => onToggleQuickFilter(filter.key)}
          >
            {filter.isPressed ? <span aria-hidden="true">✓</span> : null}
            {filter.label}
            <PillCount aria-hidden="true">{filter.countLabel}</PillCount>
          </Pill>
        ))}
        <Pill
          type="button"
          aria-pressed={isDetailsOpen}
          onClick={onToggleDetails}
        >
          {isDetailsOpen ? <span aria-hidden="true">✓</span> : null}
          Details
        </Pill>
      </Strip>

      {chips.length > 0 && (
        <ChipRow aria-label="Active filters">
          {chips.map((chip) => (
            <Chip key={chip.key}>
              {chip.label}
              <ChipRemove
                type="button"
                aria-label={`Remove filter: ${chip.label}`}
                onClick={() => onClearFilter(chip)}
              >
                {"×"}
              </ChipRemove>
            </Chip>
          ))}
        </ChipRow>
      )}
    </Card>
  );
}
