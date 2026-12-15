"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Fragment,
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
} from "react";
import styled, { css, keyframes } from "styled-components";
import { Button } from "@/components/ui/Button";
import { Checkbox } from "@/components/ui/Checkbox";
import { WaitingDots } from "@/components/ui/WaitingDots";
import { shortDate } from "@/lib/date/humanDate";
import { useDebouncedCallback } from "@/lib/hooks/useDebouncedCallback";
import { appear, LEAVE_MS, leaving } from "@/lib/motion";
import { panelStyle } from "@/lib/panel";
import { hoverFill, reachTall } from "@/lib/pointer";
import {
  DEFAULT_NUMBER_FORMAT,
  formatAmount,
  type NumberFormat,
} from "@/lib/settings/currency";
import {
  activeFilters,
  type FilterLookup,
} from "@/lib/transactions/activeFilters";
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
import { MAX_PAIRS_PER_ACTION } from "@/lib/transactions/limits";
import { descriptionKey } from "@/lib/transactions/memory";
import {
  type LedgerUrlQuery,
  PAGE_SIZE,
  PAIRS_PER_PAGE,
  pageCount,
  pageWindow,
} from "@/lib/transactions/pagination";
import type { PickerHints } from "@/lib/transactions/picker";
import {
  approvalState,
  approveAllOffer,
  approveNotice,
  beforeTags,
  daysApartLabel,
  dismissNotice,
  type MarkedPair,
  pairKey,
  pairWarnings,
  type TaggedRow,
  transferSuggestion,
  transferTags,
  UNTAGGED,
  withdrawNotice,
  withHeldPairs,
} from "@/lib/transactions/possibleTransfers";
import {
  type QuickFilterCounts,
  quickFilterPatch,
  quickFilterViews,
} from "@/lib/transactions/quickFilters";
import type {
  LedgerCategory,
  LedgerPage,
  LedgerPair,
  LedgerTransaction,
  SortColumn,
  SortDir,
} from "@/lib/transactions/server";
import { ledgerFooter, pairFooter } from "@/lib/transactions/totals";
import { visuallyHidden } from "@/lib/visuallyHidden";
import {
  bulkDeleteTransactions,
  bulkSetTransactionCategory,
  bulkSetTransactionTransfer,
  createAccountAndTransfer,
  createAndAssignCategory,
  dismissPairs,
  markPairsAsTransfer,
  restoreRows,
  setCategoryApproval,
  setTransactionCategory,
  setTransactionNote,
  setTransactionTransfer,
  unhidePairs,
  unmarkPairsAsTransfer,
} from "./actions";
import { CategoryCombobox, type NewCategoryInput } from "./CategoryCombobox";
import { DetailCard } from "./DetailCard";
import {
  DetailsLine,
  ExpandDetailsSwitcher,
  hasDetails,
  keptColumnNames,
  NoteText,
  pickColumns,
  shownColumns,
  useExpandDetails,
} from "./ExpandDetails.prototype";
import { ExtraColumns } from "./ExtraColumns";
import { FilterDrawer } from "./FilterDrawer";
import { LedgerControls } from "./LedgerControls";
import { PairGroup, PairSummary } from "./PairSummary";
import { SectionHead } from "./SectionHead";

type LedgerAccount = {
  id: string;
  name: string;
  kind: "ASSET" | "LIABILITY";
};

// The ledger is the widest thing on a phone, so there it runs edge to edge.
const Section = styled.section`
  ${panelStyle({ isFullBleedOnPhone: true })}
  margin-top: ${({ theme }) => theme.spacing["3xl"]};
  display: grid;
  gap: ${({ theme }) => theme.spacing.lg};
`;

// The ledger's amount column is 96px and a five-figure total in amount-xl
// would overflow it, so the total uses amount-strong; the rules carry the
// emphasis.
// The table's bottom line, set like the budget's grand total: between two ink
// rules on the soft ground.
const TotalCell = styled.td`
  padding: ${({ theme }) => theme.spacing.md};
  background: ${({ theme }) => theme.colors.canvasSoft};
  color: ${({ theme }) => theme.colors.ink};
  border-top: 2px solid ${({ theme }) => theme.colors.ink};
  border-bottom: 2px solid ${({ theme }) => theme.colors.ink};
  font-family: ${({ theme }) => theme.typography.control.family};
  font-size: ${({ theme }) => theme.typography.control.size};
  white-space: nowrap;
`;

// Always monochrome: a grand total takes no positive/negative colouring, so it
// never competes with the rows' signs.
const TotalAmount = styled(TotalCell)`
  text-align: right;
  font-family: ${({ theme }) => theme.typography.amountStrong.family};
  font-size: ${({ theme }) => theme.typography.amountStrong.size};
  font-weight: ${({ theme }) => theme.typography.amountStrong.weight};
  letter-spacing: ${({ theme }) => theme.typography.amountStrong.letterSpacing};
  text-transform: none;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
`;

// Seven columns (select, date, description, account, amount, category, note)
// cannot compress into a phone viewport without becoming unreadable, so below
// desktop the ledger keeps its width and pans inside this scroller.
const TableScroll = styled.div<{ $isPanning?: boolean }>`
  /* PROTOTYPE (expand details, variant 3): kept columns overflow a desktop. */
  ${({ $isPanning }) => $isPanning && "overflow-x: auto;"}
  @media (max-width: 991px) {
    overflow-x: auto;
    -webkit-overflow-scrolling: touch;
  }
`;

// `table-layout: fixed` and the colgroup below are what stop the ledger jumping
// when a row's details open. Under auto layout the detail row's colSpan=7 cell
// throws its own min-content width into the column algorithm, so expanding a
// row re-measured every column at once — the date cell grew, the description
// cell shrank and wrapped, and every row below shifted sideways. Fixed layout
// ignores spanning cells entirely: the columns are whatever the colgroup says,
// open or closed. The mobile floor rises with it, because fixed columns no
// longer compress to fit and description needs room left over inside it.
const Table = styled.table<{ $minWidth?: number }>`
  width: 100%;
  table-layout: fixed;
  /* PROTOTYPE (expand details, variant 3): room for the kept columns. */
  ${({ $minWidth }) =>
    $minWidth
      ? `@media (min-width: 768px) { min-width: ${$minWidth}px !important; }`
      : ""}
  border-collapse: collapse;
  font-family: ${({ theme }) => theme.typography.bodyMd.family};
  font-size: 14px;

  /* A tablet keeps the columns and pans them. */
  @media (max-width: 991px) and (min-width: 768px) {
    min-width: 940px;
  }

  /* A phone reads the ledger as statement lines instead (see Row): no column
     heads, no panning, every row's amount and category on screen. */
  @media (max-width: 767px) {
    display: block;

    colgroup,
    thead {
      display: none;
    }
    tbody,
    tfoot {
      display: block;
    }
    /* One band, label left and total right: the row carries the fill and
       the rules, so the gap between the two cells is not left bare. */
    tfoot tr {
      display: flex;
      justify-content: space-between;
      background: ${({ theme }) => theme.colors.canvasSoft};
      border-top: 2px solid ${({ theme }) => theme.colors.ink};
      border-bottom: 2px solid ${({ theme }) => theme.colors.ink};
    }
    tfoot td {
      border: 0;
    }
    tfoot td:empty {
      display: none;
    }
  }
`;

// In header order. Description is the only `auto` one, so it absorbs whatever
// the viewport has spare — every other column keeps the width its content
// actually needs.
// The category cell: the picker, then the approval. A suggested category is
// pencilled (dashed, italic) until it is approved.
const CategoryCell = styled.div<{ $pencilled: boolean; $isSettled?: boolean }>`
  display: flex;
  align-items: center;
  gap: ${({ theme }) => theme.spacing.sm};

  > :first-child {
    flex: 1;
    min-width: 0;
  }

  /* A row kept on screen after its change took it out of the view. The
     corner message has already said what changed, so the tick is silent. */
  ${({ $isSettled, theme }) =>
    $isSettled &&
    css`
      &::before {
        content: "✓";
        content: "✓" / "";
        flex: none;
        color: ${theme.colors.positive};
        font-weight: 700;
      }
    `}

  ${({ $pencilled, theme }) =>
    $pencilled &&
    css`
      > :first-child button {
        border-style: dashed;
        font-style: italic;
        color: ${theme.colors.body};
      }
    `}
`;

// Approving is the one thing a suggested row asks for. Unapproved, it is an
// outlined button in the action colour; approved, it reads "✓ Approved" in the
// sign green and stays a button, so a mis-click can be undone.
const Approval = styled.button<{ $approved: boolean }>`
  ${({ theme, $approved }) => css`
    flex: none;
    min-width: 92px;
    height: 28px;
    padding: 0 ${theme.spacing.sm};
    border-radius: ${theme.rounded.sm};
    font-family: ${theme.typography.control.family};
    font-size: 13px;
    font-weight: ${theme.typography.control.weight};
    cursor: pointer;
    border: 1px solid ${$approved ? "transparent" : theme.colors.primary};
    background: transparent;
    color: ${$approved ? theme.colors.positive : theme.colors.primary};
    transition: color 120ms, background-color 120ms, border-color 120ms;

    &:hover {
      border-color: ${$approved ? theme.colors.hairlineStrong : theme.colors.primary};
      background: ${$approved ? "transparent" : theme.colors.primary};
      color: ${$approved ? theme.colors.positive : theme.colors.onPrimary};
    }

    /* Waiting on the server. Not the disabled attribute: that takes keyboard
       focus off the button that was just pressed. */
    &[aria-disabled="true"] {
      cursor: progress;
    }
  `}
`;

/**
 * The colgroup's widths, with Amount as wide as the longest figure it holds.
 * The layout stays fixed, so opening a row still moves nothing; a fixed 96px
 * just could not hold "−£123,456.78", which ran into the category picker.
 */
// A category the AI pencilled in that the user has not approved yet.
const isAiPencil = (
  tx: LedgerTransaction,
): tx is LedgerTransaction & { categoryId: string } =>
  tx.categoryId !== null &&
  !tx.isCategoryConfirmed &&
  tx.isCategorySuggestedByAi;

function columnWidths(amounts: string[]): [column: string, width: string][] {
  const longest = Math.max(0, ...amounts.map((amount) => amount.length));
  return [
    ["select", "36px"],
    ["date", "100px"],
    ["description", "auto"],
    ["account", "132px"],
    ["amount", `max(96px, calc(${longest}ch + 24px))`],
    ["category", "330px"],
    ["note", "76px"],
  ];
}

// Set as the budget sheet's head: small muted labels closed by a heavy ink
// rule, so the ledger reads as the same kind of table.
const Th = styled.th<{ $align?: "right" }>`
  text-align: ${({ $align }) => ($align === "right" ? "right" : "left")};
  padding: ${({ theme }) => theme.spacing.sm};
  border-bottom: 2px solid ${({ theme }) => theme.colors.ink};
  color: ${({ theme }) => theme.colors.body};
  font-family: ${({ theme }) => theme.typography.control.family};
  font-size: 13px;
  font-weight: ${({ theme }) => theme.typography.control.weight};
  cursor: pointer;
  user-select: none;
  white-space: nowrap;
`;

// Clicking a row's plain data cells — date, description, account, amount —
// selects it. The checkbox is a 13px target, and picking the row it sits in is
// what the click was aimed at. The three things that own their own click (the
// checkbox, the category combobox, the details toggle) stop the event so a
// click there still does only its own job.
// On a phone each transaction is a statement line: date and account small on
// top, the description and its amount, then the category with its approval
// and the note toggle. Cells keep their table order (select, date,
// description, account, amount, category, note) and are placed by area.
const Row = styled.tr<{
  $leaving: boolean;
  $isOpen: boolean;
  $isFresh: boolean;
  $isSettled: boolean;
}>`
  cursor: pointer;
  ${({ $leaving }) => $leaving && leaving}

  &:hover {
    background: ${({ theme }) => theme.colors.canvasSoft};
  }

  @media (max-width: 767px) {
    display: grid;
    /* The note has a fixed track of its own: sharing the amount's meant the
       category box ended wherever that line's amount happened to. */
    grid-template-columns: 32px auto minmax(0, 1fr) auto 3.25rem;
    grid-template-areas:
      "check date account account account"
      "check description description amount amount"
      "check category category category note";
    align-items: center;
    column-gap: ${({ theme }) => theme.spacing.sm};
    row-gap: ${({ theme }) => theme.spacing.xs};
    padding: ${({ theme }) => theme.spacing.md} 0;
    border-bottom: 1px solid ${({ theme }) => theme.colors.hairline};

    > td {
      border-bottom: none;
      padding: 0;
      position: static;
      background: transparent;
    }
    > td:nth-child(1) {
      grid-area: check;
      align-self: start;
      padding-top: 2px;
    }
    > td:nth-child(2),
    > td:nth-child(4) {
      font-size: 12px;
      color: ${({ theme }) => theme.colors.body};
    }
    > td:nth-child(2) {
      grid-area: date;
    }
    > td:nth-child(3) {
      grid-area: description;
      font-size: 15px;
      font-weight: 600;
    }
    > td:nth-child(4) {
      grid-area: account;
    }
    /* PROTOTYPE (expand details, variant 3): kept-column cells sit between
       account and amount, so the last three are counted from the end. */
    > td[data-kept] {
      display: none;
    }
    > td:nth-last-child(3) {
      grid-area: amount;
      font-size: 16px;
    }
    > td:nth-last-child(2) {
      grid-area: category;
      padding-top: ${({ theme }) => theme.spacing.xs};
    }
    > td:nth-last-child(1) {
      grid-area: note;
      justify-self: end;
      padding-top: ${({ theme }) => theme.spacing.xs};
    }
  }

  /* An open row has no rule under it: its details card hangs off it. Last,
     so it outranks the phone layout's own rule. */
  ${({ $isOpen }) =>
    $isOpen &&
    css`
      &,
      > td {
        border-bottom-color: transparent;
      }
    `}

  /* A row just changed flashes green, then settles back. Last, so it outranks
     the phone layout's transparent cells. No flash under reduced motion. */
  > td {
    transition: background-color 600ms ease-out;
  }
  @media (prefers-reduced-motion: no-preference) {
    ${({ $isFresh, theme }) =>
      $isFresh &&
      css`
        &,
        > td {
          background: ${theme.colors.positiveSoft};
        }
      `}
  }
  @media (prefers-reduced-motion: reduce) {
    > td {
      transition: none;
    }
  }

  /* Changed in this view and no longer matching it: kept, greyed. */
  ${({ $isSettled, theme }) =>
    $isSettled &&
    css`
      > td {
        color: ${theme.colors.dim};
      }
    `}
`;

const Td = styled.td`
  padding: ${({ theme }) => theme.spacing.md} ${({ theme }) => theme.spacing.sm};
  border-bottom: 1px solid ${({ theme }) => theme.colors.hairline};
  color: ${({ theme }) => theme.colors.ink};
  vertical-align: middle;
`;

// Date and account cells: a date broken across two lines ("2026-08-" / "05")
// reads as noise, and the table pans horizontally anyway — these cells keep
// their content whole. Their columns are fixed-width (see columnWidths), so an
// account name longer than its column ellipsizes rather than spilling into the
// amount beside it; the cell carries a title so the full name is still readable.
const TdNowrap = styled(Td)`
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
`;

const Amount = styled.td<{ $negative: boolean; $isSettled?: boolean }>`
  padding: ${({ theme }) => theme.spacing.md} ${({ theme }) => theme.spacing.sm};
  font-weight: 600;
  border-bottom: 1px solid ${({ theme }) => theme.colors.hairline};
  text-align: right;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  color: ${({ $negative, $isSettled, theme }) =>
    $isSettled
      ? theme.colors.dim
      : $negative
        ? theme.colors.ink
        : theme.colors.positive};
`;

const Empty = styled.p`
  font-family: ${({ theme }) => theme.typography.bodyMd.family};
  font-size: ${({ theme }) => theme.typography.bodyMd.size};
  color: ${({ theme }) => theme.colors.body};
`;

const EmptyLink = styled(Link)`
  color: ${({ theme }) => theme.colors.accent};
  text-decoration: none;

  &:hover {
    text-decoration: underline;
  }
`;

// While the table pans on a phone, the selection column stays pinned so a
// bulk workflow can keep ticking rows with the category column in view — the
// same sticky-left treatment the budget/balance sheets give their category
// cell (SheetRow.styled). Opaque background so panning columns slide under it.
const stickySelect = css`
  @media (max-width: 991px) and (min-width: 768px) {
    position: sticky;
    left: 0;
    z-index: 1;
    background: ${({ theme }) => theme.colors.canvas};
  }
`;

// Narrow non-sorting header — the notes spacer column. Deliberately not
// sticky: only the selection column pins (ThSelect below); this one sits at
// the table's far edge and would ride over the pinned checkbox at full pan.
const ThCheck = styled.th`
  width: 28px;
  padding: ${({ theme }) => theme.spacing.sm};
  border-bottom: 2px solid ${({ theme }) => theme.colors.ink};
`;

// Select-all header cell; pins with its column, see stickySelect.
const ThSelect = styled(ThCheck)`
  ${stickySelect}
`;

// Checkbox cell in each row; see stickySelect.
const TdCheck = styled.td`
  padding: ${({ theme }) => theme.spacing.sm};
  border-bottom: 1px solid ${({ theme }) => theme.colors.hairline};
  vertical-align: middle;
  ${stickySelect}
`;

// Toggles the per-transaction detail panel. Accent when there's something
// saved to see (interaction/wayfinding per DESIGN.md), dim otherwise.
const NoteToggle = styled.button<{ $has: boolean }>`
  border: none;
  background: none;
  padding: 0;
  cursor: pointer;
  white-space: nowrap;
  font-family: ${({ theme }) => theme.typography.control.family};
  font-size: ${({ theme }) => theme.typography.control.size};
  /* Bold only once there is a note: fifty bold "+ Note"s outshout the rows. */
  font-weight: ${({ $has, theme }) =>
    $has ? theme.typography.control.weight : 400};
  color: ${({ $has, theme }) =>
    $has ? theme.colors.accent : theme.colors.dim};

  &:hover {
    color: ${({ theme }) => theme.colors.ink};
  }

  ${reachTall}
`;

// The open row's details: an empty cell under select and date, so the card
// starts under Description, then the card itself across the rest.
const DetailSpacer = styled.td`
  border-bottom: 1px solid ${({ theme }) => theme.colors.hairline};

  @media (max-width: 767px) {
    display: none;
  }
`;

const DetailTd = styled.td`
  padding: ${({ theme }) => `${theme.spacing.xxs} ${theme.spacing.md} ${theme.spacing.lg} 0`};
  border-bottom: 1px solid ${({ theme }) => theme.colors.hairline};

  @media (max-width: 767px) {
    padding: ${({ theme }) => `${theme.spacing.xxs} 0 ${theme.spacing.lg}`};
  }
`;

// Under the note toggle: centred on "Details" in the 76px note column, or on
// the toggle at the end of a phone's statement line.
const DETAIL_NOTCH = "27px";
const DETAIL_NOTCH_PHONE = "17px";

const LedgerDetailCard = styled(DetailCard)`
  @media (max-width: 767px) {
    &::before {
      right: ${DETAIL_NOTCH_PHONE};
    }
  }
`;

// PROTOTYPE (expand details, variant 1): on a phone the tbody is a block, so
// a plain row shrinks to its card's content; this one spans the line.
const ReadOnlyDetailRow = styled.tr`
  @media (max-width: 767px) {
    display: block;

    > td {
      display: block;
    }
  }
`;

const NoteRow = styled.div`
  display: flex;
  gap: ${({ theme }) => theme.spacing.sm};
  align-items: flex-start;
`;

const DetailHint = styled.p`
  margin: 0;
  font-family: ${({ theme }) => theme.typography.bodyMd.family};
  font-size: 13px;
  color: ${({ theme }) => theme.colors.dim};
`;

const Pagination = styled.nav`
  display: flex;
  align-items: center;
  justify-content: center;
  flex-wrap: wrap;
  gap: ${({ theme }) => theme.spacing.xs};
`;

const PageButton = styled.button<{ $current?: boolean }>`
  min-width: 30px;
  height: 30px;
  padding: 0 ${({ theme }) => theme.spacing.sm};
  background: ${({ $current, theme }) =>
    $current ? theme.colors.primary : theme.colors.canvasSoft};
  color: ${({ $current, theme }) =>
    $current ? theme.colors.onPrimary : theme.colors.ink};
  border: 1px solid
    ${({ $current, theme }) =>
      $current ? theme.colors.primary : theme.colors.hairline};
  border-radius: ${({ theme }) => theme.rounded.sm};
  font-family: ${({ theme }) => theme.typography.control.family};
  font-size: ${({ theme }) => theme.typography.control.size};
  font-weight: ${({ theme }) => theme.typography.control.weight};
  cursor: pointer;

  &:hover:not(:disabled) {
    border-color: ${({ theme }) => theme.colors.ink};
  }

  &:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  ${({ $current }) => ($current ? "" : hoverFill)}
`;

const PageGap = styled.span`
  padding: 0 ${({ theme }) => theme.spacing.xs};
  color: ${({ theme }) => theme.colors.dim};
  font-family: ${({ theme }) => theme.typography.kicker.family};
  font-size: ${({ theme }) => theme.typography.kicker.size};
`;

const NoteArea = styled.textarea`
  flex: 1;
  /* A textarea's default width (Firefox's is wide) is otherwise its floor,
     and on a phone it pushed Save past the screen's edge. */
  min-width: 0;
  resize: vertical;
  min-height: 36px;
  padding: ${({ theme }) => theme.spacing.sm}
    ${({ theme }) => theme.spacing.md};
  border: 1px solid ${({ theme }) => theme.colors.fieldBorder};
  border-radius: ${({ theme }) => theme.rounded.sm};
  font-family: ${({ theme }) => theme.typography.bodyMd.family};
  font-size: 13px;

  &:focus {
    outline: 2px solid ${({ theme }) => theme.colors.accent};
    outline-offset: -1px;
  }
`;

const Overlay = styled.div`
  position: fixed;
  inset: 0;
  z-index: 50;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: ${({ theme }) => theme.spacing["2xl"]};
  background: rgba(15, 17, 22, 0.5);
`;

const Dialog = styled.dialog`
  display: grid;
  gap: ${({ theme }) => theme.spacing.lg};
  width: 100%;
  max-width: 480px;
  margin: auto;
  padding: ${({ theme }) => theme.spacing["2xl"]};
  background: ${({ theme }) => theme.colors.canvas};
  border: none;
  border-radius: ${({ theme }) => theme.rounded.sm};
  box-shadow: 0 12px 40px rgba(0, 0, 0, 0.25);
  ${appear}
`;

const DialogTitle = styled.h3`
  margin: 0;
  font-family: ${({ theme }) => theme.typography.kicker.family};
  font-size: ${({ theme }) => theme.typography.kicker.size};
  text-transform: uppercase;
  letter-spacing: ${({ theme }) => theme.typography.kicker.letterSpacing};
  color: ${({ theme }) => theme.colors.dim};
`;

const DialogText = styled.p`
  margin: 0;
  font-family: ${({ theme }) => theme.typography.bodyMd.family};
  font-size: ${({ theme }) => theme.typography.bodyMd.size};
  color: ${({ theme }) => theme.colors.body};
`;

const DialogActions = styled.div`
  display: flex;
  justify-content: flex-end;
  gap: ${({ theme }) => theme.spacing.md};
`;

// How long a notice stays unattended. It does not close while the pointer or
// focus is on it (WCAG 2.2.1), and Show hidden pairs is there after it goes.
const NOTICE_MS = 8000;

// Where notices appear. It is always in the page, empty or not: a live region
// announces what is put into it, not its own arrival. Bottom-right on a
// desktop; on a phone, the full width inside the gutter, above the home bar.
const NoticeRegion = styled.div`
  position: fixed;
  right: ${({ theme }) => theme.spacing["2xl"]};
  bottom: ${({ theme }) => theme.spacing["2xl"]};
  z-index: 70;
  max-width: min(440px, calc(100vw - 2 * ${({ theme }) => theme.spacing["2xl"]}));

  @media (max-width: 767px) {
    left: ${({ theme }) => theme.spacing.lg};
    right: ${({ theme }) => theme.spacing.lg};
    bottom: calc(
      ${({ theme }) => theme.spacing.lg} + env(safe-area-inset-bottom, 0px)
    );
    max-width: none;
  }
`;

// What an action did, and the Undo for it while there is one. Always mounted,
// because the message inside it is the live region; with no notice it is
// hidden from sight but stays in the accessibility tree.
const Toast = styled.div<{ $isOpen: boolean }>`
  display: grid;
  gap: ${({ theme }) => theme.spacing.sm};
  padding: ${({ theme }) => theme.spacing.md}
    ${({ theme }) => theme.spacing.lg};
  background: ${({ theme }) => theme.colors.canvas};
  border: 1px solid ${({ theme }) => theme.colors.hairlineStrong};
  border-radius: ${({ theme }) => theme.rounded.sm};
  box-shadow: rgba(15, 17, 22, 0.12) 0px 6px 18px 0px;
  font-family: ${({ theme }) => theme.typography.bodyMd.family};
  font-size: 14px;
  color: ${({ theme }) => theme.colors.ink};
  ${({ $isOpen }) => ($isOpen ? appear : visuallyHidden)}
`;

const ToastLine = styled.div`
  display: flex;
  align-items: center;
  gap: ${({ theme }) => theme.spacing.md};
`;

// Undo and Keep share one size, the touch minimum under a finger: Keep looks
// lighter (words, no box) but is as easy to hit.
const ToastButton = styled(Button)`
  padding-left: ${({ theme }) => theme.spacing.lg};
  padding-right: ${({ theme }) => theme.spacing.lg};

  @media (pointer: coarse) {
    min-height: 44px;
  }
`;

const ToastText = styled.span`
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;

  strong {
    font-weight: 600;
  }
`;

const drain = keyframes`
  from { transform: scaleX(1); }
  to { transform: scaleX(0); }
`;

// The Undo's time running out: drains over NOTICE_MS, and stops while the
// notice is held, as the timer does. Kept under reduced motion: it is the
// only sign the notice will go.
const Countdown = styled.div<{ $isPaused: boolean }>`
  height: 3px;
  border-radius: 2px;
  background: ${({ theme }) => theme.colors.hairline};
  overflow: hidden;

  &::after {
    content: "";
    display: block;
    height: 100%;
    background: ${({ theme }) => theme.colors.primary};
    transform-origin: left;
    animation: ${drain} ${NOTICE_MS}ms linear forwards;
    animation-play-state: ${({ $isPaused }) => ($isPaused ? "paused" : "running")};
  }
`;

// For the keyboard; a phone has no Ctrl key, so it goes there.
const KeyHint = styled.span`
  font-size: 12px;
  color: ${({ theme }) => theme.colors.dim};

  kbd {
    font-family: inherit;
    font-size: 11px;
    padding: 0 4px;
    border: 1px solid ${({ theme }) => theme.colors.hairlineStrong};
    border-bottom-width: 2px;
    border-radius: 3px;
  }

  @media (max-width: 767px), (hover: none) {
    display: none;
  }
`;

type PairIds = { outId: string; inId: string };

// What Undo reverses: the pairs "Not a transfer" hid, or a category change.
type Undo =
  | { kind: "pairs"; pairs: PairIds[] }
  | { kind: "rows"; changes: RowChange[] };

// What an action reports back: a sentence (after a bold lead, when it names
// the rows), and what Undo reverses. A category change also offers Keep,
// named for what it keeps.
type Notice = {
  lead?: string;
  text: string;
  keepLabel?: string;
  undo: Undo | null;
};

// How long a changed row stays green.
const FRESH_MS = 900;

// Whether a key press is typing: Ctrl+Z there is the field's own undo.
const isTypingIn = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement &&
  (target.isContentEditable ||
    target.matches(
      "textarea, select, [role=combobox], input:not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit])",
    ));

const idsOf = (pairs: PairIds[]) =>
  pairs.flatMap(({ outId, inId }) => [outId, inId]);

const keyOf = ({ outId, inId }: PairIds) => pairKey(outId, inId);

// The page's Approve all, as the button a click came from.
const ALL = "all";

const savingLabel = (isWithdrawing: boolean) =>
  isWithdrawing ? "Withdrawing…" : "Approving…";

// A pair on screen: its two rows, and where its approval stands.
type ShownPair = {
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

const COLUMNS: { key: SortColumn; label: string; align?: "right" }[] = [
  { key: "date", label: "Date" },
  { key: "description", label: "Description" },
  { key: "account", label: "Account" },
  { key: "amount", label: "Amount", align: "right" },
  { key: "category", label: "Category" },
];

type LedgerProps = {
  page: LedgerPage;
  // The URL-derived query this page was rendered for.
  query: LedgerUrlQuery;
  categories: LedgerCategory[];
  // The full, unfiltered account list — not gated by canImportTransactions.
  // Used only as transfer targets and to resolve a row's transferAccountId to
  // a display name; deliberately not the importable-only list the page also
  // queries for the import picker and quick-add.
  transferAccounts: LedgerAccount[];
  transfersEnabled: boolean;
  // The user's money format, from Settings.
  currency?: string;
  numberFormat?: NumberFormat;
  /** A page-level review action, shown beside the search (Approve all). */
  reviewAction?: ReactNode;
  /**
   * Names for archived accounts and deleted categories the URL filters on —
   * a budget month's link can point at one — so their chips can say what
   * they are. Not offered anywhere else.
   */
  filterNames?: FilterLookup;
  /** Server-side counts for the Show strip's pills (the user's whole ledger,
   *  not this query). Required per pill, so a new one cannot show 0 by
   *  omission; null leaves a pill out. */
  quickFilterCounts: QuickFilterCounts;
  /** What the category picker offers first: each merchant's last category
   *  (keyed by descriptionKey) and the user's recent picks. */
  pickerHints?: PickerHints;
  /** Rows an AI suggestion run is still to fill: shown with waiting dots. */
  aiWaitingIds?: string[];
};

const NO_WAITING: string[] = [];

const NO_HINTS: PickerHints = { suggestions: {}, recentIds: [] };

export function Ledger({
  page,
  query,
  categories: initialCategories,
  transferAccounts: initialTransferAccounts,
  transfersEnabled,
  currency = "GBP",
  numberFormat = DEFAULT_NUMBER_FORMAT,
  reviewAction,
  filterNames = { accounts: [], categories: [] },
  quickFilterCounts,
  pickerHints = NO_HINTS,
  aiWaitingIds = NO_WAITING,
}: LedgerProps) {
  const aiWaiting = useMemo(() => new Set(aiWaitingIds), [aiWaitingIds]);
  const router = useRouter();
  const searchParams = useSearchParams();
  const [pending, startTransition] = useTransition();
  // Approving a pair, or withdrawing that. Its own transition: the approval
  // buttons wait on it, and nothing else does. `saving` is the button that
  // was pressed (a pair's key, or ALL), which says so until the answer comes.
  const [isApproving, startApproving] = useTransition();
  const [saving, setSaving] = useState<string | null>(null);
  // Local mirror of the server-rendered rows so mutations can apply
  // optimistically; re-adopted whenever the server re-renders the page.
  const [items, setItems] = useState<LedgerTransaction[]>(page.items);
  const [today] = useState(() => new Date());
  const [search, setSearch] = useState(query.search);
  const [categories, setCategories] = useState(initialCategories);
  const [transferAccounts, setTransferAccounts] = useState(
    initialTransferAccounts,
  );
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [leavingIds, setLeavingIds] = useState<Set<string>>(new Set());
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const toastRef = useRef<HTMLDivElement>(null);
  // The search value we last asked the URL for — see the sync effect below.
  const sentSearchRef = useRef(query.search);
  // Which row's detail panel (kept import columns + editable note) is open.
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState("");
  // PROTOTYPE (expand details): which variant, and whether Details is on.
  const details = useExpandDetails();
  // What the last pair action did, while it is on screen. Each notice has
  // its own id, so one that repeats the last still replaces it on the page.
  const [notice, setNotice] = useState<(Notice & { id: number }) | null>(null);
  const noticeCount = useRef(0);
  const [isNoticeHeld, setNoticeHeld] = useState(false);
  // How long the notice on screen has left, so a pause resumes it.
  const noticeLeft = useRef({ id: 0, ms: NOTICE_MS });
  // The pairs approved or withdrawn in this view. They stay on screen until
  // the query changes, even when a filter (Uncategorised only) stops listing
  // them, so the click that undoes it is always in reach.
  const view = JSON.stringify(query);
  const [held, setHeld] = useState<Held>({ view, ...NOTHING_HELD });
  if (held.view !== view) setHeld({ view, ...NOTHING_HELD });
  const heldByKey = new Map(
    held.pairs.map((heldPair) => [keyOf(heldPair.pair), heldPair]),
  );
  const heldRowIds = new Set(idsOf(held.pairs.map(({ pair }) => pair)));
  // The rows changed in this view: they stay on screen until the query
  // changes, even when a filter stops listing them, so the user sees what
  // they did. `freshIds` are the ones just changed, which flash green.
  const [kept, setKept] = useState<{ view: string; ids: string[] }>({
    view,
    ids: [],
  });
  if (kept.view !== view) setKept({ view, ids: [] });
  const [freshIds, setFreshIds] = useState<Set<string>>(new Set());

  const { sortColumn, sortDir } = query;
  // The possible-transfers view: rows come in pairs, and the page is pairs.
  const pairs = page.pairs;
  const isPairView = pairs !== null;
  // While pairs are held, the page keeps the pairs it had when the first was.
  // Under a filter an approved pair no longer matches, the refreshed page
  // lists the pairs after it instead, moved up. Those wait: were they to join,
  // Approve all would offer itself again for pairs nobody has looked at, and
  // its second click would approve them rather than withdraw.
  const keptOnScreen = new Set(held.onScreen);
  const listed = (pairs ?? []).filter(
    (pair) => held.pairs.length === 0 || keptOnScreen.has(keyOf(pair)),
  );
  const waiting = (pairs ?? []).length - listed.length;
  // Each pair on screen with its rows: the page's, plus the held ones it no
  // longer lists. A pair whose rows are fading out after an action is gone.
  const rowById = new Map(items.map((row) => [row.id, row]));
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
  const listedKeys = new Set((pairs ?? []).map(keyOf));
  const heldUnlisted = shown.filter(
    ({ pair }) => !listedKeys.has(keyOf(pair)),
  ).length;
  // In the pair view the rows on screen are the shown pairs' rows.
  const rows = isPairView
    ? shown.flatMap(({ out, into }) => [out, into])
    : items;
  // Rows changed in this view that the page no longer lists (they left the
  // filter): kept where they were, greyed with a tick. The pair view keeps
  // pairs its own way.
  const pageIds = new Set(page.items.map((row) => row.id));
  const keptIds = new Set(kept.ids);
  const isSettled = (id: string) =>
    !isPairView && keptIds.has(id) && !pageIds.has(id);
  const settledCount = rows.filter((row) => isSettled(row.id)).length;

  // One source for both the badge count and the chips, so the number can never
  // claim more or fewer filters than the row beneath it shows. The account
  // names come from the full active-account list rather than the importable
  // subset, so a filter can never point at an account the chip cannot name.
  const chips = activeFilters(query, {
    accounts: [...transferAccounts, ...filterNames.accounts],
    categories: [...categories, ...filterNames.categories],
  });

  const quickFilters = quickFilterViews(query, quickFilterCounts);
  // Whether anything beyond the search narrows the ledger: a chip, or a lit
  // Show pill other than Possible transfers, which is a view of its own.
  const isNarrowed =
    chips.length > 0 ||
    quickFilters.some((f) => f.isPressed && f.key !== "possibleTransfers");

  // Nets the rows on screen, not every matching row — and says which it is,
  // so a partial sum can never read as a grand total.
  const footer = isPairView
    ? pairFooter(rows, listed.length + heldUnlisted, page.total + heldUnlisted)
    : ledgerFooter(rows, page.total + settledCount);
  const baseWidths = columnWidths(
    [...rows.map((tx) => tx.amount), footer.net].map((amount) =>
      formatAmount(currency, amount, numberFormat),
    ),
  );
  // PROTOTYPE (expand details, variant 3): kept columns after Account.
  const keptNames = keptColumnNames(items);
  const keptShown = shownColumns(details, keptNames);
  const KEPT_WIDTH = 124;
  const widths: [string, string][] = [
    ...baseWidths.slice(0, 4),
    ...keptShown.map((name): [string, string] => [
      `kept:${name}`,
      `${KEPT_WIDTH}px`,
    ]),
    ...baseWidths.slice(4),
  ];
  // Every fixed column, the kept ones, and a floor for Description.
  const tableMinWidth =
    keptShown.length > 0 ? 770 + keptShown.length * KEPT_WIDTH + 240 : 0;
  const isCardOnEveryRow = details.variant === "1" && details.isDetailsOn;

  // Adopt fresh server data whenever the rendered page changes — a URL
  // navigation, or a revalidation after a mutation. Stale row selections are
  // dropped with it. A held pair's rows stay when the page stops listing them,
  // and so does a row changed in this view (see keepRows).
  //
  // Not on mount: state already starts from this page, and a box ticked while
  // the page hydrates lands before this effect runs, so clearing here unticks
  // it under the user's cursor.
  const adoptedPage = useRef(page);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the page is the trigger; the held pairs and kept rows are read as they stand when it arrives.
  useEffect(() => {
    if (page === adoptedPage.current) return;
    adoptedPage.current = page;
    const listed = new Set(page.items.map((row) => row.id));
    setItems((prev) =>
      page.pairs === null
        ? keepRows(prev, page.items, keptIds)
        : [
            ...page.items,
            ...prev.filter(
              (row) => heldRowIds.has(row.id) && !listed.has(row.id),
            ),
          ],
    );
    setSelected(new Set());
  }, [page]);

  // A notice closes once it has been on screen, unattended, for NOTICE_MS.
  // Hover or focus pauses it, as it does the countdown bar, rather than
  // starting it again.
  useEffect(() => {
    if (!notice || isNoticeHeld) return;
    if (noticeLeft.current.id !== notice.id)
      noticeLeft.current = { id: notice.id, ms: NOTICE_MS };
    const started = Date.now();
    const timer = setTimeout(() => setNotice(null), noticeLeft.current.ms);
    return () => {
      clearTimeout(timer);
      if (noticeLeft.current.id === notice.id)
        noticeLeft.current.ms -= Date.now() - started;
    };
  }, [notice, isNoticeHeld]);

  // The changed rows' green fades after a moment.
  useEffect(() => {
    if (freshIds.size === 0) return;
    const timer = setTimeout(() => setFreshIds(new Set()), FRESH_MS);
    return () => clearTimeout(timer);
  }, [freshIds]);

  // Ctrl+Z / Cmd+Z undoes while an Undo is offered, but never while the user
  // is typing: the search box and a note keep the browser's own undo.
  const undoRef = useRef<() => void>(() => {});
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

  useEffect(() => {
    setCategories(initialCategories);
    setTransferAccounts(initialTransferAccounts);
  }, [initialCategories, initialTransferAccounts]);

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
    setSearch(query.search);
  }, [query.search]);

  // The whole ledger query lives in the URL, so the server renders exactly the
  // requested page and back/forward + shareable links work. Filter and sort
  // changes replace the history entry (and reset to page 1); page navigation
  // pushes so the back button steps through pages.
  const updateParams = (
    patch: Record<string, string | null>,
    mode: "push" | "replace",
  ) => {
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
    updateParams({ q: next || null, page: null }, "replace");
  }, 300);

  const onSearch = (value: string) => {
    setSearch(value);
    runSearch(value);
  };

  const onSort = (key: SortColumn) => {
    const dir: SortDir =
      sortColumn === key && sortDir === "desc" ? "asc" : "desc";
    // The default order (date desc) keeps a clean URL.
    if (key === "date" && dir === "desc") {
      updateParams({ sort: null, dir: null, page: null }, "replace");
    } else {
      updateParams({ sort: key, dir, page: null }, "replace");
    }
  };

  const totalPages = pageCount(
    page.total,
    isPairView ? PAIRS_PER_PAGE : PAGE_SIZE,
  );

  // Lets the held pairs go, which shows the ones waiting behind them. The
  // selection goes too: it may name rows that are leaving.
  const showWaiting = () => {
    setHeld({ view, ...NOTHING_HELD });
    setSelected(new Set());
  };

  // The pairs waiting on this page are the next ones: they moved up into it
  // as the approved pairs left the filter. Turning the page shows them,
  // rather than passing over them to the page after.
  const goToPage = (n: number) =>
    waiting > 0 && (n === query.page || n === query.page + 1)
      ? showWaiting()
      : updateParams({ page: n <= 1 ? null : String(n) }, "push");

  // Rows that no longer belong on screen fade before they go, so the eye can
  // follow what a categorise or a delete just did. The server's next render
  // drops them for good; this only covers the moment in between.
  const dismissRows = (ids: string[]) => {
    setLeavingIds((prev) => new Set([...prev, ...ids]));
    setTimeout(() => {
      setItems((prev) => prev.filter((t) => !ids.includes(t.id)));
      setLeavingIds(
        (prev) => new Set([...prev].filter((id) => !ids.includes(id))),
      );
    }, LEAVE_MS);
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

  const categoryName = (categoryId: string | null, from = categories) =>
    categoryId === null
      ? "Uncategorised"
      : (from.find((category) => category.id === categoryId)?.label ??
        "a category");

  const transferName = (accountId: string, from = transferAccounts) =>
    `Transfer to ${from.find((account) => account.id === accountId)?.name ?? "another account"}`;

  const onSelect = (transactionId: string, categoryId: string | null) => {
    changeRows([transactionId], choose(categoryId), categoryName(categoryId));
    startTransition(async () => {
      await setTransactionCategory({ transactionId, categoryId });
    });
  };

  // Approves a pencilled category, or withdraws an approval so the row goes
  // back to pencil.
  const onApprove = (transactionId: string, approved: boolean) => {
    setItems((prev) =>
      prev.map((t) =>
        t.id === transactionId
          ? { ...t, ...toTag((approved ? approve : withdraw)(fromTag(t))) }
          : t,
      ),
    );
    startTransition(async () => {
      await setCategoryApproval({ transactionIds: [transactionId], approved });
    });
  };

  const onTransfer = (transactionId: string, accountId: string) => {
    changeRows(
      [transactionId],
      markTransfer(accountId),
      transferName(accountId),
    );
    startTransition(async () => {
      await setTransactionTransfer({ transactionId, accountId });
    });
  };

  // Creating the account or category and tagging the rows is one action, so
  // the rows change when it answers. Undo puts the rows back and leaves what
  // was created.
  const createAccountAndTransferFor = (ids: string[], name: string) => {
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

  const createAndAssignFor = (ids: string[], input: NewCategoryInput) => {
    startTransition(async () => {
      const created = await createAndAssignCategory({
        transactionIds: ids,
        ...input,
      });
      setCategories((prev) =>
        [...prev, created].sort(
          (a, b) =>
            a.type.localeCompare(b.type) || a.label.localeCompare(b.label),
        ),
      );
      changeRows(ids, choose(created.id), created.label);
    });
  };

  const onCreateAccountAndTransfer = (transactionId: string, name: string) =>
    createAccountAndTransferFor([transactionId], name);

  const onCreateAndAssign = (transactionId: string, input: NewCategoryInput) =>
    createAndAssignFor([transactionId], input);

  const sortMark = (key: SortColumn) =>
    sortColumn === key ? (sortDir === "desc" ? " ↓" : " ↑") : "";

  const hasSelection = selected.size > 0;

  const allOnPageSelected =
    rows.length > 0 && rows.every((t) => selected.has(t.id));

  const toggleRow = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const toggleAllOnPage = () =>
    setSelected(allOnPageSelected ? new Set() : new Set(rows.map((t) => t.id)));

  // The categorize-select-categorize loop: once a batch is categorised, clear
  // the search and put the cursor back in it so the next merchant can be
  // typed straight away.
  const resetSearchForNextBatch = () => {
    setSearch("");
    runSearch("");
    searchRef.current?.focus();
  };

  // Applies a category to every selected row, then commits in one server
  // round-trip.
  const onBulkCategorise = (categoryId: string | null) => {
    const ids = Array.from(selected);
    changeRows(ids, choose(categoryId), categoryName(categoryId));
    setSelected(new Set());
    startTransition(async () => {
      await bulkSetTransactionCategory({ transactionIds: ids, categoryId });
    });
    resetSearchForNextBatch();
  };

  // Tags every selected row as a transfer to `accountId`. Rows that belong to
  // the target account are left untouched — the server skips them too (a
  // transfer to itself is meaningless).
  const onBulkTransfer = (accountId: string) => {
    const ids = items
      .filter((t) => selected.has(t.id) && t.accountId !== accountId)
      .map((t) => t.id);
    changeRows(ids, markTransfer(accountId), transferName(accountId));
    setSelected(new Set());
    if (ids.length > 0) {
      startTransition(async () => {
        await bulkSetTransactionTransfer({ transactionIds: ids, accountId });
      });
    }
    resetSearchForNextBatch();
  };

  // Bulk mirrors of the combobox's create affordances: one action creates the
  // category/account and tags the whole selection.
  const onBulkCreateAndAssign = (input: NewCategoryInput) => {
    createAndAssignFor(Array.from(selected), input);
    setSelected(new Set());
    resetSearchForNextBatch();
  };

  const onBulkCreateAccountAndTransfer = (name: string) => {
    createAccountAndTransferFor(Array.from(selected), name);
    setSelected(new Set());
    resetSearchForNextBatch();
  };

  const toggleExpanded = (tx: LedgerTransaction) => {
    if (expandedId === tx.id) {
      setExpandedId(null);
      return;
    }
    setExpandedId(tx.id);
    setNoteDraft(tx.note ?? "");
  };

  const saveNote = (transactionId: string) => {
    const note = noteDraft.trim();
    setItems((prev) =>
      prev.map((t) =>
        t.id === transactionId ? { ...t, note: note || null } : t,
      ),
    );
    setExpandedId(null);
    startTransition(async () => {
      await setTransactionNote({ transactionId, note });
    });
  };

  // Pairs whose both rows are ticked: a pair is ticked as one, so this is
  // every pair the selection touches.
  const tickedPairs = shown.filter(
    ({ pair }) => selected.has(pair.outId) && selected.has(pair.inId),
  );
  const selectedPairs: PairIds[] = tickedPairs.map(
    ({ pair: { outId, inId } }) => ({ outId, inId }),
  );

  const togglePair = (pair: LedgerPair) =>
    setSelected((prev) => {
      const next = new Set(prev);
      const isTicked = prev.has(pair.outId) && prev.has(pair.inId);
      for (const id of [pair.outId, pair.inId]) {
        if (isTicked) next.delete(id);
        else next.add(id);
      }
      return next;
    });

  // Sets the category cell of the rows named, leaving the rest as they are.
  const tagRows = (tags: TaggedRow[]) => {
    const byId = new Map(tags.map((tag) => [tag.id, tag]));
    setItems((prev) =>
      prev.map((row) => {
        const tag = byId.get(row.id);
        return tag ? { ...row, ...tag } : row;
      }),
    );
  };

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
  const onApprovePairs = (
    chosen: ShownPair[],
    from: string | null,
    left = 0,
  ) => {
    const sent = chosen.slice(0, MAX_PAIRS_PER_ACTION);
    if (isApproving || sent.length === 0) return;
    hold(sent);
    setSaving(from);
    startApproving(async () => {
      const { marked, skipped } = await markPairsAsTransfer({
        pairs: sent.map(({ pair: { outId, inId } }) => ({ outId, inId })),
      });
      const before = new Map(marked.map((pair) => [keyOf(pair), pair]));
      tagRows(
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
  const onWithdrawPairs = (chosen: ShownPair[], from: string) => {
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
      tagRows(restored.flatMap(beforeTags));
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

  const onMarkPairs = () => {
    if (isApproving) return;
    onApprovePairs(
      tickedPairs.filter(({ isApproved }) => !isApproved),
      null,
    );
    setSelected(new Set());
  };

  const showNotice = (next: Notice) => {
    noticeCount.current += 1;
    setNoticeHeld(false);
    setNotice({ ...next, id: noticeCount.current });
  };

  // The chosen pairs' rows fade while their action runs. Once it answers, the
  // pairs it acted on leave the list and the rest come back: a pair the
  // server did not store must not stay hidden with nothing behind it.
  const fadePairs = (chosen: PairIds[]) =>
    setLeavingIds((prev) => new Set([...prev, ...idsOf(chosen)]));

  const settlePairs = (chosen: PairIds[], stayed: PairIds[]) => {
    const stays = new Set(idsOf(stayed));
    const faded = new Set(idsOf(chosen));
    setItems((prev) => prev.filter((t) => !faded.has(t.id) || stays.has(t.id)));
    setLeavingIds((prev) => new Set([...prev].filter((id) => !faded.has(id))));
  };

  // "Not a transfer" hides the pairs (with an Undo); "Unhide" brings hidden
  // ones back. Either way they leave this view.
  const onDismissPairs = () => {
    const chosen = selectedPairs;
    fadePairs(chosen);
    setSelected(new Set());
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

  const onUnhidePairs = () => {
    const chosen = selectedPairs;
    fadePairs(chosen);
    setSelected(new Set());
    startTransition(async () => {
      await unhidePairs({ pairs: chosen });
      settlePairs(chosen, []);
    });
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

  // Undo: unhides the pairs "Not a transfer" hid, or puts back the rows a
  // category change touched. Rows change when the server answers, not
  // before: a row changed since keeps its newer change, and the notice says
  // how many did.
  const onUndo = () => {
    const undo = notice?.undo;
    if (!undo) return;
    returnFocus(
      undo.kind === "rows"
        ? undo.changes.map(({ id }) => id)
        : undo.pairs.flatMap(({ outId, inId }) => [outId, inId]),
    );
    setNotice(null);
    setNoticeHeld(false);
    if (undo.kind === "pairs") {
      startTransition(async () => {
        await unhidePairs({ pairs: undo.pairs });
      });
      return;
    }
    startTransition(async () => {
      const { restored, skipped } = await restoreRows({ rows: undo.changes });
      tagRows(restoredTags(undo.changes, restored));
      showNotice({
        text: undoNotice(restored.length, skipped.length),
        undo: null,
      });
    });
  };
  undoRef.current = onUndo;

  // Keep: accepts the change and closes the notice now rather than at the end
  // of its countdown.
  const onKeep = () => {
    const undo = notice?.undo;
    if (undo?.kind === "rows") returnFocus(undo.changes.map(({ id }) => id));
    setNotice(null);
    setNoticeHeld(false);
  };

  const pairActions =
    selectedPairs.length === 0 ? null : query.showHiddenPairs ? (
      <Button type="button" onClick={onUnhidePairs}>
        Unhide
      </Button>
    ) : (
      <>
        {/* Waits like the approval buttons: it is the same action. */}
        <Button type="button" onClick={onMarkPairs} aria-disabled={isApproving}>
          Mark as transfer
        </Button>
        <Button variant="outline" type="button" onClick={onDismissPairs}>
          Not a transfer
        </Button>
      </>
    );

  // The page's Approve all: every pair without a warning, then the way back.
  const offer =
    isPairView && !query.showHiddenPairs ? approveAllOffer(shown) : null;
  const approveAll = offer ? (
    <Approval
      type="button"
      $approved={offer.action === "withdraw"}
      aria-pressed={offer.action === "withdraw"}
      // One name whichever way it reads, like the toggles beside the rows.
      aria-label="Approve all possible transfers on this page"
      aria-disabled={isApproving}
      title={
        offer.action === "withdraw"
          ? "Approved. Click to undo."
          : "Marks every pair on this page as a transfer, except pairs with a warning."
      }
      onClick={() =>
        offer.action === "withdraw"
          ? onWithdrawPairs(offer.pairs, ALL)
          : onApprovePairs(
              offer.pairs,
              ALL,
              shown.filter((pair) => !pair.isEligible && !pair.isApproved)
                .length,
            )
      }
    >
      {isApproving && saving === ALL
        ? savingLabel(offer.action === "withdraw")
        : offer.action === "withdraw"
          ? "✓ All approved"
          : `Approve all ${offer.pairs.length}`}
    </Approval>
  ) : null;

  const pairLabel = (pair: LedgerPair) =>
    [
      `${pair.outAccountName} → ${pair.inAccountName}`,
      formatAmount(currency, pair.amount, numberFormat),
      daysApartLabel(pair.daysApart),
    ].join(" · ");

  // One ledger row and, when open, its details. `inPair` marks a row shown
  // under a possible-transfer pair: no checkbox of its own (the pair's tick
  // selects both), a click toggles the pair, and no note. `suggestion` is the
  // transfer its pair suggests, pencilled in where the row has nothing.
  const renderRow = (
    tx: LedgerTransaction,
    inPair: LedgerPair | null,
    suggestion: string | null,
  ) => (
    <Fragment key={tx.id}>
      <Row
        data-row-id={tx.id}
        $leaving={leavingIds.has(tx.id)}
        $isOpen={expandedId === tx.id || (isCardOnEveryRow && hasDetails(tx))}
        $isFresh={freshIds.has(tx.id)}
        $isSettled={isSettled(tx.id)}
        onClick={() => (inPair ? togglePair(inPair) : toggleRow(tx.id))}
      >
        <TdCheck>
          {inPair ? null : (
            <Checkbox
              checked={selected.has(tx.id)}
              onChange={() => toggleRow(tx.id)}
              // Without this the change handler and the row's click
              // handler both fire and cancel each other out.
              onClick={(e) => e.stopPropagation()}
              aria-label={`Select ${tx.description}`}
            />
          )}
        </TdCheck>
        <TdNowrap>{shortDate(tx.date, today)}</TdNowrap>
        <Td>
          {tx.description}
          {details.variant === "2" && details.isDetailsOn ? (
            <DetailsLine note={tx.note} extra={tx.extra} />
          ) : null}
          {keptShown.length > 0 ? (
            <DetailsLine
              note={null}
              extra={pickColumns(tx.extra, keptShown)}
              phoneOnly
            />
          ) : null}
        </Td>
        <TdNowrap title={tx.accountName}>{tx.accountName}</TdNowrap>
        {keptShown.map((name) => (
          <TdNowrap key={name} data-kept title={tx.extra?.[name]}>
            {tx.extra?.[name] ?? ""}
          </TdNowrap>
        ))}
        <Amount $negative={tx.amount < 0} $isSettled={isSettled(tx.id)}>
          {formatAmount(currency, tx.amount, numberFormat)}
        </Amount>
        <Td onClick={(e) => e.stopPropagation()}>
          <CategoryCell
            data-category-cell
            $isSettled={isSettled(tx.id)}
            $pencilled={
              suggestion !== null ||
              (tx.categoryId !== null && !tx.isCategoryConfirmed)
            }
            title={
              suggestion === null
                ? undefined
                : "Suggested from the other row of this pair. Nothing is saved until you approve the transfer."
            }
          >
            <CategoryCombobox
              categories={categories}
              transferAccounts={transferAccounts}
              value={tx.categoryId}
              transferAccountId={tx.transferAccountId}
              placeholder={
                aiWaiting.has(tx.id) &&
                tx.categoryId === null &&
                tx.transferAccountId === null ? (
                  <WaitingDots label="Suggesting a category" />
                ) : (
                  (suggestion ?? undefined)
                )
              }
              ownAccountId={tx.accountId}
              defaultType={tx.amount < 0 ? "EXPENSE" : "INCOME"}
              transfersEnabled={transfersEnabled}
              subject={tx.description}
              // Only for a row with nothing yet: a filed row's own filing is
              // its merchant's latest, so it would only suggest itself.
              suggestion={
                tx.categoryId === null && tx.transferAccountId === null
                  ? (pickerHints.suggestions[descriptionKey(tx.description)] ??
                    null)
                  : isAiPencil(tx)
                    ? { categoryId: tx.categoryId, isSuggestedByAi: true }
                    : null
              }
              recentIds={pickerHints.recentIds}
              // A ticked row speaks for the whole selection: its
              // category box does what the controls card's does.
              onSelect={(categoryId) =>
                selected.has(tx.id)
                  ? onBulkCategorise(categoryId)
                  : onSelect(tx.id, categoryId)
              }
              onCreate={(input) =>
                selected.has(tx.id)
                  ? onBulkCreateAndAssign(input)
                  : onCreateAndAssign(tx.id, input)
              }
              onTransfer={(accountId) =>
                selected.has(tx.id)
                  ? onBulkTransfer(accountId)
                  : onTransfer(tx.id, accountId)
              }
              onCreateAccount={(name) =>
                selected.has(tx.id)
                  ? onBulkCreateAccountAndTransfer(name)
                  : onCreateAccountAndTransfer(tx.id, name)
              }
            />
            {tx.categoryId !== null && (
              <Approval
                type="button"
                $approved={tx.isCategoryConfirmed}
                aria-pressed={tx.isCategoryConfirmed}
                aria-label={`Approve the category for ${tx.description}`}
                title={
                  tx.isCategoryConfirmed
                    ? "Approved. Click to undo."
                    : tx.isCategorySuggestedByAi
                      ? "Suggested by AI. Approve it if it's right."
                      : "Suggested from your history. Approve it if it's right."
                }
                onClick={() => onApprove(tx.id, !tx.isCategoryConfirmed)}
              >
                {tx.isCategoryConfirmed ? "✓ Approved" : "Approve"}
              </Approval>
            )}
          </CategoryCell>
        </Td>
        {/* In a pair the job is matching the two sides, so a row offers
            only what its import kept, and no note. */}
        <Td onClick={(e) => e.stopPropagation()}>
          {inPair && !tx.extra ? null : (
            <NoteToggle
              type="button"
              $has={Boolean(tx.note || tx.extra)}
              aria-expanded={expandedId === tx.id}
              onClick={() => toggleExpanded(tx)}
            >
              {inPair
                ? "Details"
                : tx.note
                  ? "Note ●"
                  : tx.extra
                    ? "Details"
                    : "+ Note"}
            </NoteToggle>
          )}
        </Td>
      </Row>
      {expandedId === tx.id && (
        <tr>
          <DetailSpacer colSpan={2} />
          <DetailTd colSpan={5 + keptShown.length}>
            <LedgerDetailCard $notchRight={DETAIL_NOTCH}>
              {tx.extra ? (
                <>
                  <ExtraColumns extra={tx.extra} />
                  <DetailHint>
                    Showing only the columns ticked under “Also keep” when this
                    statement was imported.
                  </DetailHint>
                </>
              ) : null}
              {inPair ? null : (
                <NoteRow>
                  <NoteArea
                    value={noteDraft}
                    onChange={(e) => setNoteDraft(e.target.value)}
                    placeholder="Add a note…"
                    aria-label={`Note for ${tx.description}`}
                  />
                  <Button
                    variant="outline"
                    type="button"
                    onClick={() => setExpandedId(null)}
                  >
                    Cancel
                  </Button>
                  <Button type="button" onClick={() => saveNote(tx.id)}>
                    Save
                  </Button>
                </NoteRow>
              )}
            </LedgerDetailCard>
          </DetailTd>
        </tr>
      )}
      {/* PROTOTYPE (expand details, variant 1): the same card, read-only. */}
      {expandedId !== tx.id && isCardOnEveryRow && hasDetails(tx) && (
        <ReadOnlyDetailRow>
          <DetailSpacer colSpan={2} />
          <DetailTd colSpan={5}>
            <LedgerDetailCard $notchRight={DETAIL_NOTCH}>
              {tx.extra ? <ExtraColumns extra={tx.extra} /> : null}
              {tx.note ? <NoteText>{tx.note}</NoteText> : null}
            </LedgerDetailCard>
          </DetailTd>
        </ReadOnlyDetailRow>
      )}
    </Fragment>
  );

  const onBulkDelete = () => {
    const ids = Array.from(selected);
    dismissRows(ids);
    setSelected(new Set());
    setConfirmDelete(false);
    startTransition(async () => {
      await bulkDeleteTransactions({ transactionIds: ids });
    });
  };

  return (
    <Section>
      <SectionHead>Review transactions</SectionHead>

      <LedgerControls
        search={search}
        searchRef={searchRef}
        onSearch={onSearch}
        chips={chips}
        onClearFilter={(chip) =>
          updateParams({ ...chip.clear, page: null }, "replace")
        }
        onOpenFilters={() => setFiltersOpen(true)}
        quickFilters={quickFilters}
        onToggleQuickFilter={(key) =>
          updateParams(quickFilterPatch(key, query), "replace")
        }
        selectedCount={selected.size}
        onClearSelection={() => setSelected(new Set())}
        onDelete={() => setConfirmDelete(true)}
        // In the pair view the slot is the pairs' Approve all: beside the
        // categories' one it would read as the same button twice.
        reviewAction={
          isPairView && !query.showHiddenPairs ? approveAll : reviewAction
        }
        selectionActions={pairActions}
        detailsToggle={{
          isPressed: details.isDetailsOn,
          onToggle: () =>
            updateParams(
              { details: details.isDetailsOn ? null : "1" },
              "replace",
            ),
        }}
        categorizer={
          <CategoryCombobox
            categories={categories}
            transferAccounts={transferAccounts}
            value={null}
            transferAccountId={null}
            // Bulk selections can span accounts, so no account is excluded
            // here; the server skips any row already owned by the target.
            ownAccountId=""
            defaultType="EXPENSE"
            transfersEnabled={transfersEnabled}
            subject={`${selected.size} selected`}
            recentIds={pickerHints.recentIds}
            disabled={!hasSelection}
            placeholder="Set category…"
            fill
            alwaysClearable
            triggerLabel="Set category for selected transactions"
            onSelect={onBulkCategorise}
            onCreate={onBulkCreateAndAssign}
            onTransfer={onBulkTransfer}
            onCreateAccount={onBulkCreateAccountAndTransfer}
          />
        }
      />

      <FilterDrawer
        open={filtersOpen}
        query={query}
        accounts={transferAccounts}
        categories={categories}
        transfersEnabled={transfersEnabled}
        keptColumns={
          details.variant === "3"
            ? {
                names: keptNames,
                ticked:
                  details.tickedColumns === null
                    ? keptNames
                    : keptNames.filter((name) =>
                        details.tickedColumns?.includes(name),
                      ),
              }
            : undefined
        }
        onClose={() => setFiltersOpen(false)}
        onApply={(params) => {
          setFiltersOpen(false);
          updateParams({ ...params, page: null }, "replace");
        }}
      />

      {rows.length === 0 ? (
        <Empty>
          {/* Any narrowing at all — the toggle, the search box, or a drawer
              filter — means the ledger is not necessarily empty, just this
              view of it. The first-run copy below would read as "your
              transactions are gone". */}
          {query.showHiddenPairs ? (
            "No hidden pairs."
          ) : isPairView && !search && !isNarrowed ? (
            "No possible transfers: no two rows in different accounts cancel each other out."
          ) : search || isNarrowed ? (
            "No transactions match."
          ) : (
            <>
              No transactions yet — import a statement above. First time?{" "}
              {/* This is where new users now land, so it's the one empty state
                  most likely to be someone's first screen. */}
              <EmptyLink href="/guide">See how it works</EmptyLink>.
            </>
          )}
        </Empty>
      ) : (
        <TableScroll data-ledger-scroller $isPanning={keptShown.length > 0}>
          <Table $minWidth={tableMinWidth}>
            <colgroup>
              {widths.map(([column, width]) => (
                <col key={column} style={{ width }} />
              ))}
            </colgroup>
            <thead>
              <tr>
                <ThSelect>
                  <Checkbox
                    checked={allOnPageSelected}
                    indeterminate={hasSelection && !allOnPageSelected}
                    onChange={toggleAllOnPage}
                    aria-label="Select all transactions on this page"
                  />
                </ThSelect>
                {COLUMNS.map((col) => (
                  <Fragment key={col.key}>
                    <Th
                      $align={col.align}
                      // Pairs keep their own order (newest first), so the
                      // columns do not sort in that view.
                      onClick={isPairView ? undefined : () => onSort(col.key)}
                    >
                      {col.label}
                      {isPairView ? null : sortMark(col.key)}
                    </Th>
                    {col.key === "account"
                      ? keptShown.map((name) => (
                          <Th key={name} style={{ cursor: "default" }}>
                            {name}
                          </Th>
                        ))
                      : null}
                  </Fragment>
                ))}
                <ThCheck aria-label="Notes" />
              </tr>
            </thead>
            {isPairView ? (
              shown.map((entry) => {
                const { pair, out, into, isApproved } = entry;
                const isTicked = selected.has(out.id) && selected.has(into.id);
                const label = pairLabel(pair);
                // The user said a hidden pair is not a transfer.
                const suggest = (
                  row: LedgerTransaction,
                  other: LedgerTransaction,
                ) => (pair.isHidden ? null : transferSuggestion(row, other));
                return (
                  <PairGroup
                    key={`${pair.outId}|${pair.inId}`}
                    $selected={isTicked}
                    $approved={isApproved}
                  >
                    <PairSummary
                      label={label}
                      warnings={pairWarnings(pair)}
                      checked={isTicked}
                      onToggle={() => togglePair(pair)}
                      span={widths.length - 1}
                      action={
                        pair.isHidden ? null : (
                          <Approval
                            type="button"
                            $approved={isApproved}
                            aria-pressed={isApproved}
                            aria-label={`Approve transfer ${label}`}
                            title={
                              isApproved
                                ? "Approved. Click to undo."
                                : "Marks both rows as a transfer between these two accounts."
                            }
                            aria-disabled={isApproving}
                            onClick={(e) => {
                              // The line's own click ticks the pair.
                              e.stopPropagation();
                              if (isApproved)
                                onWithdrawPairs([entry], keyOf(pair));
                              else onApprovePairs([entry], keyOf(pair));
                            }}
                          >
                            {isApproving && saving === keyOf(pair)
                              ? savingLabel(isApproved)
                              : isApproved
                                ? "✓ Approved"
                                : "Approve transfer"}
                          </Approval>
                        )
                      }
                    />
                    {renderRow(out, pair, suggest(out, into))}
                    {renderRow(into, pair, suggest(into, out))}
                  </PairGroup>
                );
              })
            ) : (
              <tbody>{items.map((tx) => renderRow(tx, null, null))}</tbody>
            )}
            <tfoot>
              <tr>
                {/* Spans select + date so the label starts under Description,
                    leaving the figure aligned beneath the Amount column. */}
                <TotalCell colSpan={3}>{footer.label}</TotalCell>
                <TotalCell />
                {keptShown.map((name) => (
                  <TotalCell key={name} />
                ))}
                <TotalAmount>
                  {formatAmount(currency, footer.net, numberFormat)}
                </TotalAmount>
                <TotalCell />
                <TotalCell />
              </tr>
            </tfoot>
          </Table>
        </TableScroll>
      )}

      {(totalPages > 1 || waiting > 0) && (
        <Pagination aria-label="Ledger pages">
          <PageButton
            type="button"
            disabled={query.page <= 1 || pending}
            onClick={() => goToPage(query.page - 1)}
            aria-label="Previous page"
          >
            ◀
          </PageButton>
          {pageWindow(query.page, totalPages).map((item, i) =>
            item === "gap" ? (
              // biome-ignore lint/suspicious/noArrayIndexKey: gaps have no identity beyond position
              <PageGap key={`gap-${i}`}>…</PageGap>
            ) : (
              <PageButton
                key={item}
                type="button"
                $current={item === query.page}
                aria-current={item === query.page ? "page" : undefined}
                disabled={pending}
                onClick={() => goToPage(item)}
              >
                {item}
              </PageButton>
            ),
          )}
          <PageButton
            type="button"
            disabled={(query.page >= totalPages && waiting === 0) || pending}
            onClick={() => goToPage(query.page + 1)}
            aria-label="Next page"
          >
            ▶
          </PageButton>
        </Pagination>
      )}

      <NoticeRegion>
        <Toast
          ref={toastRef}
          data-ledger-notice
          $isOpen={notice !== null}
          onMouseEnter={() => setNoticeHeld(true)}
          onMouseLeave={() => setNoticeHeld(false)}
          onFocus={() => setNoticeHeld(true)}
          onBlur={() => setNoticeHeld(false)}
        >
          <ToastLine>
            {/* The live region holds the message alone, so the buttons
                beside it are not read out with it. Each notice is a new
                element in it, so a repeated sentence is announced again. */}
            <ToastText role="status" aria-live="polite">
              {notice ? (
                <span key={notice.id}>
                  {notice.lead ? <strong>{notice.lead}</strong> : null}
                  {notice.lead ? " " : null}
                  {notice.text}
                </span>
              ) : null}
            </ToastText>
            {notice?.undo ? (
              <ToastButton
                variant="outline"
                type="button"
                onClick={onUndo}
                aria-keyshortcuts="Control+Z Meta+Z"
              >
                Undo
              </ToastButton>
            ) : null}
            {notice?.undo && notice.keepLabel ? (
              <ToastButton
                variant="text"
                type="button"
                onClick={onKeep}
                aria-label={notice.keepLabel}
              >
                Keep
              </ToastButton>
            ) : null}
          </ToastLine>
          {notice?.undo ? (
            <>
              <Countdown key={notice.id} aria-hidden $isPaused={isNoticeHeld} />
              <KeyHint aria-hidden>
                <kbd>Ctrl</kbd>/<kbd>⌘</kbd>+<kbd>Z</kbd> also undoes
              </KeyHint>
            </>
          ) : null}
        </Toast>
      </NoticeRegion>

      {confirmDelete && (
        <Overlay
          onClick={(e) => {
            if (e.target === e.currentTarget) setConfirmDelete(false);
          }}
        >
          <Dialog open aria-label="Confirm delete">
            <DialogTitle>Delete {selected.size} transaction(s)?</DialogTitle>
            <DialogText>
              Deleting imported transactions leaves your records incomplete —
              totals, budget actuals and averages will no longer match your bank
              statements. If these rows are miscategorised or noise, consider
              categorising them (or tagging them as transfers) instead, so your
              history stays accurate.
            </DialogText>
            <DialogActions>
              <Button
                variant="outline"
                type="button"
                onClick={() => setConfirmDelete(false)}
              >
                Keep them
              </Button>
              <Button
                variant="destructive"
                type="button"
                onClick={onBulkDelete}
              >
                Delete {selected.size} transaction(s)
              </Button>
            </DialogActions>
          </Dialog>
        </Overlay>
      )}
      <ExpandDetailsSwitcher />
    </Section>
  );
}
