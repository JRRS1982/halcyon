"use client";

import Link from "next/link";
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
import { appear, leaving } from "@/lib/motion";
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
import type { LedgerCategory } from "@/lib/transactions/categories";
import type {
  LedgerPage,
  LedgerPair,
  LedgerTransaction,
  SortColumn,
} from "@/lib/transactions/ledger";
import type { LedgerUrlQuery } from "@/lib/transactions/ledgerUrl";
import { descriptionKey } from "@/lib/transactions/memory";
import {
  PAGE_SIZE,
  PAIRS_PER_PAGE,
  pageCount,
  pageWindow,
} from "@/lib/transactions/pagination";
import type { PickerHints } from "@/lib/transactions/picker";
import {
  daysApartLabel,
  pairWarnings,
  transferSuggestion,
} from "@/lib/transactions/possibleTransfers";
import {
  type QuickFilterCounts,
  quickFilterViews,
} from "@/lib/transactions/quickFilters";
import { ledgerFooter, pairFooter } from "@/lib/transactions/totals";
import { visuallyHidden } from "@/lib/visuallyHidden";
import { CategoryCombobox, type NewCategoryInput } from "./CategoryCombobox";
import { DetailCard } from "./DetailCard";
import { ExtraColumns } from "./ExtraColumns";
import { FilterDrawer } from "./FilterDrawer";
import { LedgerControls } from "./LedgerControls";
import { PairGroup, PairSummary } from "./PairSummary";
import { SectionHead } from "./SectionHead";
import { useLedgerUrl } from "./useLedgerUrl";
import { NOTICE_MS, useNotice } from "./useNotice";
import { usePairReview } from "./usePairReview";
import { type LedgerAccount, useRowEdits } from "./useRowEdits";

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
const TableScroll = styled.div`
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
const Table = styled.table`
  width: 100%;
  table-layout: fixed;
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
       category box ended wherever that line's amount happened to. Wide
       enough for "Details ●", the toggle's longest label. */
    grid-template-columns: 32px auto minmax(0, 1fr) auto 4rem;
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
    > td:nth-child(5) {
      grid-area: amount;
      font-size: 16px;
    }
    > td:nth-child(6) {
      grid-area: category;
      padding-top: ${({ theme }) => theme.spacing.xs};
    }
    > td:nth-child(7) {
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

// Toggles the per-transaction details card. Accent when there's something
// saved to see (interaction/wayfinding per DESIGN.md), dim otherwise; a dot
// after it marks a row that holds a note.
const NoteToggle = styled.button<{ $has: boolean }>`
  border: none;
  background: none;
  padding: 0;
  cursor: pointer;
  white-space: nowrap;
  font-family: ${({ theme }) => theme.typography.control.family};
  font-size: ${({ theme }) => theme.typography.control.size};
  /* Bold only once there is something to see: fifty bold toggles outshout
     the rows. */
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

// In a pair the job is matching the two sides, so a row offers only what its
// import kept, and no note.
const hasNote = (tx: LedgerTransaction, inPair: LedgerPair | null) =>
  !inPair && Boolean(tx.note);
const hasDetails = (tx: LedgerTransaction, inPair: LedgerPair | null) =>
  !inPair || Boolean(tx.extra);

// The row holding a details card. On a phone the tbody is a block, so a plain
// row would shrink to its card's content; this one spans the line.
const DetailRow = styled.tr`
  @media (max-width: 767px) {
    display: block;

    > td {
      display: block;
    }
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

const NoteRow = styled.div`
  display: flex;
  gap: ${({ theme }) => theme.spacing.sm};
  align-items: flex-start;
`;

// The note as read-only text in its card, keeping the line breaks typed.
const NoteText = styled.p`
  margin: 0;
  font-family: ${({ theme }) => theme.typography.bodyMd.family};
  font-size: ${({ theme }) => theme.typography.bodyMd.size};
  line-height: ${({ theme }) => theme.typography.bodyMd.lineHeight};
  color: ${({ theme }) => theme.colors.ink};
  white-space: pre-line;
  overflow-wrap: anywhere;
`;

// Add note / Edit note: words only, at the card's start, not stretched across.
const NoteAction = styled(Button)`
  justify-self: start;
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

const savingLabel = (isWithdrawing: boolean) =>
  isWithdrawing ? "Withdrawing…" : "Approving…";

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
  // The ledger's one transition: every navigation and every save runs in it,
  // so the page buttons wait on both.
  const [pending, startTransition] = useTransition();
  const [today] = useState(() => new Date());
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  // The rows and pairs changed in this view stay on screen until the query
  // changes.
  const view = JSON.stringify(query);
  const clearSelection = () => setSelected(new Set());

  const url = useLedgerUrl(query, startTransition);
  // Undo reverses through the two hooks below; it only runs once they exist.
  const notice = useNotice({
    onUndo: (undo) =>
      undo.kind === "rows"
        ? edits.undo(undo.changes)
        : review.undoDismiss(undo.pairs),
    searchRef,
  });
  const edits = useRowEdits({
    page,
    view,
    isDetailsOpen: url.isDetailsOpen,
    categories: initialCategories,
    transferAccounts: initialTransferAccounts,
    startTransition,
    showNotice: notice.show,
  });
  const review = usePairReview({
    page,
    isShowingHidden: query.showHiddenPairs,
    view,
    rows: edits,
    selected,
    clearSelection,
    startTransition,
    showNotice: notice.show,
  });
  const { categories, transferAccounts } = edits;
  // A view switch: the address changes, the page is not asked for again, and
  // a note being written stays open through it.
  const toggleDetailsOpen = () => {
    url.toggleDetailsOpen();
    edits.resetCards();
  };

  const { sortColumn, sortDir } = query;
  // The possible-transfers view: rows come in pairs, and the page is pairs.
  const isPairView = page.pairs !== null;
  // In the pair view the rows on screen are the shown pairs' rows.
  const rows = isPairView
    ? review.shown.flatMap(({ out, into }) => [out, into])
    : edits.items;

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
    ? pairFooter(
        rows,
        review.listedCount + review.heldUnlistedCount,
        page.total + review.heldUnlistedCount,
      )
    : ledgerFooter(rows, page.total + edits.settledCount);
  const widths = columnWidths(
    [...rows.map((tx) => tx.amount), footer.net].map((amount) =>
      formatAmount(currency, amount, numberFormat),
    ),
  );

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
    edits.adopt(page, review.heldRowIds);
    setSelected(new Set());
  }, [page]);

  const totalPages = pageCount(
    page.total,
    isPairView ? PAIRS_PER_PAGE : PAGE_SIZE,
  );

  // The pairs waiting on this page are the next ones: they moved up into it
  // as the approved pairs left the filter. Turning the page shows them,
  // rather than passing over them to the page after.
  const goToPage = (n: number) =>
    review.waiting > 0 && (n === query.page || n === query.page + 1)
      ? review.showWaiting()
      : url.goToPage(n);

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

  // The categorize-select-categorize loop: a change applies to every selected
  // row, then the search clears and the cursor goes back in it so the next
  // merchant can be typed straight away.
  const onSelection = (edit: (ids: string[]) => void) => {
    edit(Array.from(selected));
    setSelected(new Set());
    url.clearSearch();
    searchRef.current?.focus();
  };

  const onBulkCategorise = (categoryId: string | null) =>
    onSelection((ids) => edits.categoriseAll(ids, categoryId));

  const onBulkTransfer = (accountId: string) =>
    onSelection((ids) => edits.transferAll(ids, accountId));

  const onBulkCreateAndAssign = (input: NewCategoryInput) =>
    onSelection((ids) => edits.createCategory(ids, input));

  const onBulkCreateAccountAndTransfer = (name: string) =>
    onSelection((ids) => edits.createAccount(ids, name));

  const pairActions =
    review.selectedPairs.length === 0 ? null : query.showHiddenPairs ? (
      <Button type="button" onClick={review.unhideSelected}>
        Unhide
      </Button>
    ) : (
      <>
        {/* Waits like the approval buttons: it is the same action. */}
        <Button
          type="button"
          onClick={review.markSelected}
          aria-disabled={review.isApproving}
        >
          Mark as transfer
        </Button>
        <Button
          variant="outline"
          type="button"
          onClick={review.dismissSelected}
        >
          Not a transfer
        </Button>
      </>
    );

  // The page's Approve all: every pair without a warning, then the way back.
  const { offer } = review;
  const approveAll = offer ? (
    <Approval
      type="button"
      $approved={offer.action === "withdraw"}
      aria-pressed={offer.action === "withdraw"}
      // One name whichever way it reads, like the toggles beside the rows.
      aria-label="Approve all possible transfers on this page"
      aria-disabled={review.isApproving}
      title={
        offer.action === "withdraw"
          ? "Approved. Click to undo."
          : "Marks every pair on this page as a transfer, except pairs with a warning."
      }
      onClick={review.approveAll}
    >
      {review.isSavingAll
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
        $leaving={edits.isLeaving(tx.id)}
        $isOpen={hasDetails(tx, inPair) && edits.isExpanded(tx.id)}
        $isFresh={edits.isFresh(tx.id)}
        $isSettled={edits.isSettled(tx.id)}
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
        <Td>{tx.description}</Td>
        <TdNowrap title={tx.accountName}>{tx.accountName}</TdNowrap>
        <Amount $negative={tx.amount < 0} $isSettled={edits.isSettled(tx.id)}>
          {formatAmount(currency, tx.amount, numberFormat)}
        </Amount>
        <Td onClick={(e) => e.stopPropagation()}>
          <CategoryCell
            data-category-cell
            $isSettled={edits.isSettled(tx.id)}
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
                  : edits.categorise(tx.id, categoryId)
              }
              onCreate={(input) =>
                selected.has(tx.id)
                  ? onBulkCreateAndAssign(input)
                  : edits.createCategory([tx.id], input)
              }
              onTransfer={(accountId) =>
                selected.has(tx.id)
                  ? onBulkTransfer(accountId)
                  : edits.transfer(tx.id, accountId)
              }
              onCreateAccount={(name) =>
                selected.has(tx.id)
                  ? onBulkCreateAccountAndTransfer(name)
                  : edits.createAccount([tx.id], name)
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
                onClick={() => edits.approve(tx.id, !tx.isCategoryConfirmed)}
              >
                {tx.isCategoryConfirmed ? "✓ Approved" : "Approve"}
              </Approval>
            )}
          </CategoryCell>
        </Td>
        <Td onClick={(e) => e.stopPropagation()}>
          {hasDetails(tx, inPair) ? (
            <NoteToggle
              type="button"
              $has={hasNote(tx, inPair) || Boolean(tx.extra)}
              aria-expanded={edits.isExpanded(tx.id)}
              aria-label={
                hasNote(tx, inPair) ? "Details, with a note" : undefined
              }
              onClick={() => edits.toggleDetails(tx)}
            >
              Details
              {hasNote(tx, inPair) ? <span aria-hidden="true"> ●</span> : null}
            </NoteToggle>
          ) : null}
        </Td>
      </Row>
      {hasDetails(tx, inPair) && edits.isExpanded(tx.id) && (
        <DetailRow>
          <DetailSpacer colSpan={2} />
          <DetailTd colSpan={5}>
            <LedgerDetailCard $notchRight={DETAIL_NOTCH}>
              {tx.extra ? <ExtraColumns extra={tx.extra} /> : null}
              {/* Said once on the card opened on its own; on every card at
                  once it would repeat down the page. */}
              {tx.extra && !url.isDetailsOpen ? (
                <DetailHint>
                  Showing only the columns ticked under “Also keep” when this
                  statement was imported.
                </DetailHint>
              ) : null}
              {inPair ? null : edits.editingId === tx.id ? (
                <NoteRow>
                  <NoteArea
                    value={edits.noteDraft}
                    onChange={(e) => edits.setNoteDraft(e.target.value)}
                    placeholder="Add a note…"
                    aria-label={`Note for ${tx.description}`}
                  />
                  <Button
                    variant="outline"
                    type="button"
                    onClick={edits.cancelEditing}
                  >
                    Cancel
                  </Button>
                  <Button type="button" onClick={() => edits.saveNote(tx.id)}>
                    Save
                  </Button>
                </NoteRow>
              ) : (
                <>
                  {tx.note ? <NoteText>{tx.note}</NoteText> : null}
                  <NoteAction
                    variant="text"
                    type="button"
                    aria-label={`${tx.note ? "Edit" : "Add"} note for ${tx.description}`}
                    onClick={() => edits.startEditing(tx)}
                  >
                    {tx.note ? "Edit note" : "Add note"}
                  </NoteAction>
                </>
              )}
            </LedgerDetailCard>
          </DetailTd>
        </DetailRow>
      )}
    </Fragment>
  );

  const onBulkDelete = () => {
    edits.remove(Array.from(selected));
    setSelected(new Set());
    setConfirmDelete(false);
  };

  return (
    <Section>
      <SectionHead>Review transactions</SectionHead>

      <LedgerControls
        search={url.search}
        searchRef={searchRef}
        onSearch={url.setSearch}
        chips={chips}
        onClearFilter={(chip) => url.filter(chip.clear)}
        onOpenFilters={() => setFiltersOpen(true)}
        quickFilters={quickFilters}
        onToggleQuickFilter={url.toggleQuickFilter}
        selectedCount={selected.size}
        onClearSelection={() => setSelected(new Set())}
        onDelete={() => setConfirmDelete(true)}
        // In the pair view the slot is the pairs' Approve all: beside the
        // categories' one it would read as the same button twice.
        reviewAction={
          isPairView && !query.showHiddenPairs ? approveAll : reviewAction
        }
        selectionActions={pairActions}
        isDetailsOpen={url.isDetailsOpen}
        onToggleDetails={toggleDetailsOpen}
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
        onClose={() => setFiltersOpen(false)}
        onApply={(params) => {
          setFiltersOpen(false);
          url.filter(params);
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
          ) : isPairView && !url.search && !isNarrowed ? (
            "No possible transfers: no two rows in different accounts cancel each other out."
          ) : url.search || isNarrowed ? (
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
        <TableScroll data-ledger-scroller>
          <Table>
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
                  <Th
                    key={col.key}
                    $align={col.align}
                    // Pairs keep their own order (newest first), so the
                    // columns do not sort in that view.
                    onClick={isPairView ? undefined : () => url.sortBy(col.key)}
                  >
                    {col.label}
                    {isPairView ? null : sortMark(col.key)}
                  </Th>
                ))}
                <ThCheck aria-label="Notes" />
              </tr>
            </thead>
            {isPairView ? (
              review.shown.map((entry) => {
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
                            aria-disabled={review.isApproving}
                            onClick={(e) => {
                              // The line's own click ticks the pair.
                              e.stopPropagation();
                              review.toggleApproval(entry);
                            }}
                          >
                            {review.isSavingPair(pair)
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
              <tbody>
                {edits.items.map((tx) => renderRow(tx, null, null))}
              </tbody>
            )}
            <tfoot>
              <tr>
                {/* Spans select + date so the label starts under Description,
                    leaving the figure aligned beneath the Amount column. */}
                <TotalCell colSpan={3}>{footer.label}</TotalCell>
                <TotalCell />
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

      {(totalPages > 1 || review.waiting > 0) && (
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
            disabled={
              (query.page >= totalPages && review.waiting === 0) || pending
            }
            onClick={() => goToPage(query.page + 1)}
            aria-label="Next page"
          >
            ▶
          </PageButton>
        </Pagination>
      )}

      <NoticeRegion>
        <Toast
          ref={notice.toastRef}
          data-ledger-notice
          $isOpen={notice.current !== null}
          {...notice.holdHandlers}
        >
          <ToastLine>
            {/* The live region holds the message alone, so the buttons
                beside it are not read out with it. Each notice is a new
                element in it, so a repeated sentence is announced again. */}
            <ToastText role="status" aria-live="polite">
              {notice.current ? (
                <span key={notice.current.id}>
                  {notice.current.lead ? (
                    <strong>{notice.current.lead}</strong>
                  ) : null}
                  {notice.current.lead ? " " : null}
                  {notice.current.text}
                </span>
              ) : null}
            </ToastText>
            {notice.current?.undo ? (
              <ToastButton
                variant="outline"
                type="button"
                onClick={notice.undo}
                aria-keyshortcuts="Control+Z Meta+Z"
              >
                Undo
              </ToastButton>
            ) : null}
            {notice.current?.undo && notice.current.keepLabel ? (
              <ToastButton
                variant="text"
                type="button"
                onClick={notice.keep}
                aria-label={notice.current.keepLabel}
              >
                Keep
              </ToastButton>
            ) : null}
          </ToastLine>
          {notice.current?.undo ? (
            <>
              <Countdown
                key={notice.current.id}
                aria-hidden
                $isPaused={notice.isHeld}
              />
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
    </Section>
  );
}
