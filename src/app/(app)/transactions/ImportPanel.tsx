"use client";

import { useRouter } from "next/navigation";
import {
  type ChangeEvent,
  type FormEvent,
  Fragment,
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useTransition,
} from "react";
import styled from "styled-components";
import { Button } from "@/components/ui/Button";
import { Checkbox } from "@/components/ui/Checkbox";
import { shortDate } from "@/lib/date/humanDate";
import { appear } from "@/lib/motion";
import { reachTall } from "@/lib/pointer";
import {
  DEFAULT_NUMBER_FORMAT,
  formatAmount,
  type NumberFormat,
} from "@/lib/settings/currency";
import {
  type BalancePrompt,
  balanceStepCopy,
  editableBalance,
  readBalance,
} from "@/lib/transactions/balancePrompt";
import { parseCsv } from "@/lib/transactions/csv";
import { DATE_FORMATS, type DateFormat } from "@/lib/transactions/date";
import {
  type ColumnMapping,
  columnValues,
  guessLeaveOut,
  guessMapping,
  isLeftOut,
  type LeaveOutRule,
  type MappedRow,
  mapRows,
  pairOpposites,
} from "@/lib/transactions/import";
import {
  MAX_IMPORT_FILE_BYTES,
  MAX_IMPORT_FILE_MB,
  MAX_IMPORT_ROWS,
} from "@/lib/transactions/limits";
import {
  commitImport,
  type ImportPreview,
  type ImportResult,
  previewImport,
  saveBalanceAfterImport,
} from "./actions";
import { DetailCard } from "./DetailCard";
import { ExtraColumns } from "./ExtraColumns";

type Account = { id: string; name: string };

// The modal body: everything between the title and the action row stacks with
// the same rhythm the old inline panel used. The same minmax(0, …) clamp as
// the dialog's own grid — without it this inner grid re-introduces the
// intrinsic-width stretch the dialog clamp just removed.
const ModalBody = styled.div`
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: ${({ theme }) => theme.spacing.xl};
`;

const Label = styled.span`
  font-family: ${({ theme }) => theme.typography.control.family};
  font-size: ${({ theme }) => theme.typography.control.size};
  font-weight: ${({ theme }) => theme.typography.control.weight};
  color: ${({ theme }) => theme.colors.body};
`;

const FileRow = styled.label`
  display: inline-flex;
  align-items: center;
  gap: ${({ theme }) => theme.spacing.md};
  cursor: pointer;
`;

const HiddenFile = styled.input`
  position: absolute;
  width: 1px;
  height: 1px;
  opacity: 0;
`;

// The page's call to action: picking a file opens the import modal. Filled as
// the primary button is, because importing a statement is the cheapest way to
// fill a month and the thing a new user should reach for first; typing a line
// stays secondary.
const FileButton = styled.span`
  display: inline-flex;
  align-items: center;
  padding: ${({ theme }) => theme.spacing.sm}
    ${({ theme }) => theme.spacing.lg};
  border: 1px solid ${({ theme }) => theme.colors.primary};
  border-radius: ${({ theme }) => theme.rounded.sm};
  background: ${({ theme }) => theme.colors.primary};
  color: ${({ theme }) => theme.colors.onPrimary};
  font-family: ${({ theme }) => theme.typography.control.family};
  font-size: ${({ theme }) => theme.typography.control.size};
  font-weight: ${({ theme }) => theme.typography.control.weight};
  /* The shared button's line height, so this sits level with the buttons
     beside it. */
  line-height: ${({ theme }) => theme.typography.control.lineHeight};
  white-space: nowrap;
  transition: opacity 100ms;

  /* Filled, so it answers the pointer as the primary button does. */
  @media (hover: hover) {
    &:hover {
      opacity: 0.85;
    }
  }

  /* The real control is the hidden file input before this, so its keyboard
     focus has to be drawn here or it is drawn nowhere. */
  ${HiddenFile}:focus-visible + & {
    outline: 2px solid ${({ theme }) => theme.colors.focus};
    outline-offset: 2px;
  }
`;

// States the import limits up front, so a too-big file is a known boundary
// rather than a surprise rejection.

const FileName = styled.span`
  font-family: ${({ theme }) => theme.typography.bodyMd.family};
  font-size: ${({ theme }) => theme.typography.bodyMd.size};
  color: ${({ theme }) => theme.colors.body};
`;

const MapGrid = styled.div`
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
  gap: ${({ theme }) => theme.spacing.lg};
`;

const Field = styled.label`
  display: grid;
  gap: ${({ theme }) => theme.spacing.sm};
`;

const Select = styled.select`
  padding: ${({ theme }) => theme.spacing.sm}
    ${({ theme }) => theme.spacing.md};
  border: 1px solid ${({ theme }) => theme.colors.fieldBorder};
  border-radius: ${({ theme }) => theme.rounded.sm};
  background: ${({ theme }) => theme.colors.field};
  color: ${({ theme }) => theme.colors.ink};
  font-family: ${({ theme }) => theme.typography.bodyMd.family};
  font-size: ${({ theme }) => theme.typography.bodyMd.size};
`;

const Input = styled.input`
  padding: ${({ theme }) => theme.spacing.sm}
    ${({ theme }) => theme.spacing.md};
  border: 1px solid ${({ theme }) => theme.colors.fieldBorder};
  border-radius: ${({ theme }) => theme.rounded.sm};
  background: ${({ theme }) => theme.colors.field};
  color: ${({ theme }) => theme.colors.ink};
  font-family: ${({ theme }) => theme.typography.bodyMd.family};
  font-size: ${({ theme }) => theme.typography.bodyMd.size};
`;

// 16px on a phone, so iOS does not zoom the page when the field takes focus.
const AmountInput = styled(Input)`
  min-height: 36px;

  @media (max-width: 767px) {
    font-size: 16px;
  }
`;

const CheckRow = styled.label`
  display: inline-flex;
  align-items: center;
  gap: ${({ theme }) => theme.spacing.sm};
  font-family: ${({ theme }) => theme.typography.bodyMd.family};
  font-size: ${({ theme }) => theme.typography.bodyMd.size};
  color: ${({ theme }) => theme.colors.body};
`;

const Table = styled.table`
  width: 100%;
  border-collapse: collapse;
  font-family: ${({ theme }) => theme.typography.bodyMd.family};
  font-size: 13px;
`;

const Th = styled.th`
  text-align: left;
  padding: ${({ theme }) => theme.spacing.sm};
  border-bottom: 1px solid ${({ theme }) => theme.colors.hairline};
  color: ${({ theme }) => theme.colors.dim};
  font-weight: 600;
  white-space: nowrap;
`;

// nowrap: the preview shows statement rows as records — a date broken across
// two lines reads as noise. The table keeps its natural width and pans inside
// PreviewScroll instead.
const Td = styled.td<{ $bad?: boolean; $isStruck?: boolean }>`
  padding: ${({ theme }) => theme.spacing.sm};
  border-bottom: 1px solid ${({ theme }) => theme.colors.hairline};
  color: ${({ $bad, theme }) => ($bad ? theme.colors.dim : theme.colors.ink)};
  text-decoration: ${({ $isStruck }) => ($isStruck ? "line-through" : "none")};
  white-space: nowrap;
`;

const Summary = styled.p`
  font-family: ${({ theme }) => theme.typography.bodyMd.family};
  font-size: ${({ theme }) => theme.typography.bodyMd.size};
  color: ${({ theme }) => theme.colors.body};
`;

// The destination account gets its own card, set apart from the column
// mapping, so statements don't land in the wrong account by default.
const DestinationCard = styled.div`
  display: grid;
  gap: ${({ theme }) => theme.spacing.sm};
  padding: ${({ theme }) => theme.spacing.lg};
  border: 1px solid ${({ theme }) => theme.colors.hairlineStrong};
  border-radius: ${({ theme }) => theme.rounded.sm};
  background: ${({ theme }) => theme.colors.canvasSoft};
`;

const DestinationLine = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: ${({ theme }) => theme.spacing.md};

  > * {
    flex: 0 1 320px;
  }
`;

const Note = styled.p`
  margin: 0;
  font-family: ${({ theme }) => theme.typography.bodyMd.family};
  font-size: 13px;
  color: ${({ theme }) => theme.colors.body};
`;

const KeepRow = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: ${({ theme }) => theme.spacing.lg};
  margin: ${({ theme }) => theme.spacing.sm} 0;
`;

const Overlay = styled.div`
  position: fixed;
  inset: 0;
  z-index: 50;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: ${({ theme }) => theme.spacing["2xl"]};
  background: rgba(0, 0, 0, 0.4);
`;

const Dialog = styled.dialog`
  display: grid;
  /* minmax(0, …): without the 0 floor, any child's intrinsic width (the
     preview table's nowrap rows, the two-column map grid) stretches the track
     wider than the dialog and everything to the right is clipped off a phone
     screen. Clamped, wide children wrap or pan inside their own scrollers. */
  grid-template-columns: minmax(0, 1fr);
  gap: ${({ theme }) => theme.spacing.lg};
  width: 100%;
  max-width: 460px;
  margin: auto;
  padding: ${({ theme }) => theme.spacing["2xl"]};
  background: ${({ theme }) => theme.colors.canvas};
  border: none;
  border-radius: ${({ theme }) => theme.rounded.sm};
  box-shadow: 0 12px 40px rgba(0, 0, 0, 0.25);
  ${appear}
`;

// The import flow is a task, not page furniture — it gets a wide working
// modal (the preview table needs more room than a confirm dialog).
const ImportDialog = styled(Dialog)`
  max-width: 720px;
  max-height: 88vh;
  overflow-y: auto;
`;

// The duplicates confirm stacks above the import modal.
const ConfirmOverlay = styled(Overlay)`
  z-index: 60;
`;

// The step after an import asks one question, so it keeps the confirm
// dialog's width. It scrolls inside itself where a phone's keyboard leaves
// less room than it needs.
const StepDialog = styled(Dialog)`
  max-height: 88dvh;
  overflow-y: auto;
`;

const StepForm = styled.form`
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: ${({ theme }) => theme.spacing.lg};
`;

// Says the import is done before the step asks for anything.
const Kicker = styled.p`
  font-family: ${({ theme }) => theme.typography.kicker.family};
  font-size: ${({ theme }) => theme.typography.kicker.size};
  font-weight: ${({ theme }) => theme.typography.kicker.weight};
  letter-spacing: ${({ theme }) => theme.typography.kicker.letterSpacing};
  text-transform: uppercase;
  color: ${({ theme }) => theme.colors.accent};
`;

const ErrorText = styled.p`
  font-family: ${({ theme }) => theme.typography.bodyMd.family};
  font-size: 13px;
  color: ${({ theme }) => theme.colors.negative};
`;

// min-width: 0 — the dialog is a grid, and a grid item's default min-width
// lets the preview table's intrinsic width force the whole track wider than
// the dialog. On a phone that pushed every other row (the mapping selects
// included) past the dialog's clipped edge. Zeroed, the table pans in here.
// position: relative makes this the containing block for the headers'
// visually hidden labels. Without it they resolve against the open <dialog>,
// so a label sitting past the panned table's edge widened the whole dialog.
const PreviewScroll = styled.div`
  position: relative;
  max-height: 240px;
  overflow: auto;
  min-width: 0;
`;

// Post-import confirmation, anchored bottom-right per DESIGN.md's toast spec.
const Toast = styled.div`
  position: fixed;
  right: ${({ theme }) => theme.spacing["2xl"]};
  bottom: ${({ theme }) => theme.spacing["2xl"]};
  z-index: 70;
  padding: ${({ theme }) => theme.spacing.md}
    ${({ theme }) => theme.spacing.lg};
  background: ${({ theme }) => theme.colors.canvas};
  border: 1px solid ${({ theme }) => theme.colors.hairline};
  border-radius: ${({ theme }) => theme.rounded.sm};
  box-shadow: rgba(15, 17, 22, 0.08) 0px 4px 12px 0px;
  font-family: ${({ theme }) => theme.typography.bodyMd.family};
  font-size: ${({ theme }) => theme.typography.bodyMd.size};
  color: ${({ theme }) => theme.colors.ink};

  p {
    margin: 0;
  }
  p + p {
    margin-top: ${({ theme }) => theme.spacing.xs};
  }
`;

const DialogTitle = styled.h2`
  margin: 0;
  font-family: ${({ theme }) => theme.typography.amountXl.family};
  font-size: ${({ theme }) => theme.typography.amountXl.size};
  font-weight: ${({ theme }) => theme.typography.amountXl.weight};
  letter-spacing: ${({ theme }) => theme.typography.amountXl.letterSpacing};
  color: ${({ theme }) => theme.colors.ink};
`;

const DupList = styled.div`
  display: grid;
  gap: ${({ theme }) => theme.spacing.sm};
  max-height: 280px;
  overflow-y: auto;

  /* Every row here is a label, so the row is the target. A tick box's own
     reach past its edge would overrun this list and make a short one scroll. */
  & input::after {
    content: none;
  }
`;

const DupRow = styled.label`
  display: flex;
  align-items: center;
  gap: ${({ theme }) => theme.spacing.sm};
  font-family: ${({ theme }) => theme.typography.bodyMd.family};
  font-size: 13px;
  color: ${({ theme }) => theme.colors.ink};
  cursor: pointer;
`;

// flex-wrap: the primary's label carries the count and account name ("Import 3
// transactions into Current Account"), which outgrows a phone row — wrapped,
// Cancel keeps its place instead of being shoved off the dialog's edge.
const DialogActions = styled.div`
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: ${({ theme }) => theme.spacing.md};
`;

const SectionHead = styled.h3`
  margin: 0;
  font-family: ${({ theme }) => theme.typography.control.family};
  font-size: ${({ theme }) => theme.typography.control.size};
  font-weight: ${({ theme }) => theme.typography.control.weight};
  color: ${({ theme }) => theme.colors.ink};
`;

// A pair of left-out rows that cancel each other, set apart as one unit.
const PairGroup = styled.div`
  display: grid;
  gap: ${({ theme }) => theme.spacing.xs};
  padding: ${({ theme }) => theme.spacing.sm} ${({ theme }) => theme.spacing.md};
  border: 1px solid ${({ theme }) => theme.colors.hairline};
  border-radius: ${({ theme }) => theme.rounded.sm};
`;

const PairLine = styled.div`
  display: flex;
  justify-content: space-between;
  gap: ${({ theme }) => theme.spacing.md};
  padding-left: ${({ theme }) => theme.spacing.xl};
  font-family: ${({ theme }) => theme.typography.bodyMd.family};
  font-size: 13px;
  color: ${({ theme }) => theme.colors.ink};
`;

// An unpaired skipped row, padded and aligned to match a PairGroup's lines.
const SingleRow = styled(DupRow)`
  padding: 0 ${({ theme }) => theme.spacing.md};

  > span:first-of-type {
    flex: 1;
  }
`;

const DetailsToggle = styled.button`
  padding: 0;
  border: none;
  background: none;
  cursor: pointer;
  color: ${({ theme }) => theme.colors.accent};
  font-family: ${({ theme }) => theme.typography.control.family};
  font-size: 13px;
  font-weight: ${({ theme }) => theme.typography.control.weight};

  &:hover {
    color: ${({ theme }) => theme.colors.ink};
  }

  ${reachTall}
`;

// The opened row's kept columns. Wraps, unlike the nowrap cells above it, so a
// wide statement reads as lines rather than one long pan.
// An open row has no rule under it: its details card hangs off it.
const PreviewRow = styled.tr<{ $isOpen: boolean }>`
  ${({ $isOpen }) => ($isOpen ? "> td { border-bottom-color: transparent; }" : "")}
`;

// Under the Date column, so the card starts under Description.
const DetailSpacer = styled.td`
  border-bottom: 1px solid ${({ theme }) => theme.colors.hairline};
`;

// Centred on the "Details" toggle at the end of the row. The toggle's column
// shrinks to fit it (ThToggle), so the toggle's place is fixed from the right.
const DETAIL_NOTCH = "17px";

const ThToggle = styled(Th)`
  width: 1%;
`;

const DetailTd = styled.td`
  display: table-cell;
  padding: ${({ theme }) => `${theme.spacing.xxs} ${theme.spacing.sm} ${theme.spacing.md} 0`};
  border-bottom: 1px solid ${({ theme }) => theme.colors.hairline};
  white-space: normal;
`;

const VisuallyHidden = styled.span`
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
  white-space: nowrap;
`;

// The import's settings, each folded to one summary line until changed.
const SettingList = styled.div`
  display: grid;
  border-top: 1px solid ${({ theme }) => theme.colors.hairline};
`;

// Open, the row is shaded and barred in the accent, so its controls read as
// belonging to that line rather than as a new section.
const SettingItem = styled.div<{ $isOpen: boolean }>`
  display: grid;
  grid-template-columns: 96px minmax(0, 1fr) auto;
  gap: ${({ theme }) => theme.spacing.md};
  align-items: baseline;
  padding: ${({ theme }) => theme.spacing.sm} 0;
  border-bottom: 1px solid ${({ theme }) => theme.colors.hairline};
  font-family: ${({ theme }) => theme.typography.bodyMd.family};
  font-size: 14px;
  color: ${({ theme }) => theme.colors.ink};

  ${({ $isOpen, theme }) =>
    $isOpen
      ? `
    padding: ${theme.spacing.sm} ${theme.spacing.md} ${theme.spacing.md};
    background: ${theme.colors.canvasSoft};
    border-left: 3px solid ${theme.colors.accent};
  `
      : ""}

  @media (max-width: 560px) {
    grid-template-columns: minmax(0, 1fr) auto;
  }
`;

const SettingLabel = styled.span<{ $isOpen: boolean }>`
  font-family: ${({ theme }) => theme.typography.kicker.family};
  font-size: ${({ theme }) => theme.typography.kicker.size};
  font-weight: ${({ theme }) => theme.typography.kicker.weight};
  letter-spacing: ${({ theme }) => theme.typography.kicker.letterSpacing};
  text-transform: uppercase;
  color: ${({ $isOpen, theme }) => ($isOpen ? theme.colors.accent : theme.colors.dim)};

  @media (max-width: 560px) {
    grid-column: 1 / -1;
  }
`;

const SettingToggle = styled.button`
  padding: 0;
  border: none;
  background: none;
  cursor: pointer;
  white-space: nowrap;
  color: ${({ theme }) => theme.colors.accent};
  font-family: ${({ theme }) => theme.typography.control.family};
  font-size: 13px;
  font-weight: ${({ theme }) => theme.typography.control.weight};

  &:hover {
    color: ${({ theme }) => theme.colors.ink};
  }
`;

// Indented under the summary, not the label, behind a dashed rule.
const SettingPanel = styled.div`
  grid-column: 2 / -1;
  display: grid;
  gap: ${({ theme }) => theme.spacing.md};
  margin-top: ${({ theme }) => theme.spacing.xs};
  padding-top: ${({ theme }) => theme.spacing.md};
  border-top: 1px dashed ${({ theme }) => theme.colors.hairlineStrong};

  @media (max-width: 560px) {
    grid-column: 1 / -1;
  }
`;

const NarrowSelect = styled(Select)`
  max-width: 220px;
`;

const ThNum = styled(Th)`
  text-align: right;
`;

const TdNum = styled(Td)`
  text-align: right;
`;

const Tag = styled.td`
  padding: ${({ theme }) => theme.spacing.sm};
  border-bottom: 1px solid ${({ theme }) => theme.colors.hairline};
  color: ${({ theme }) => theme.colors.dim};
  font-size: 12px;
  white-space: nowrap;
`;

type Setting = "columns" | "details" | "skipping";

const DATE_FORMAT_LABEL = {
  DMY: "Day / Month / Year",
  MDY: "Month / Day / Year",
  YMD: "Year / Month / Day",
} satisfies Record<DateFormat, string>;

const DATE_FORMAT_SHORT = {
  DMY: "day/month/year",
  MDY: "month/day/year",
  YMD: "year/month/day",
} satisfies Record<DateFormat, string>;

const SKIP_REASON = "Moves between your own pots aren't spending or income";

// How many kept columns the folded Details line names before "+N".
const SUMMARY_COLUMNS = 4;

const NEW_ACCOUNT = "__new__";
const NO_COLUMN = "";
const PREVIEW_LIMIT = 8;

const money = (n: number): string =>
  `£${Math.abs(n).toLocaleString("en-GB", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

// What the review step holds: the server's duplicate check, plus the rows the
// leave-out rule matched. A row that is both is listed once, as left out.
type Review = { preview: ImportPreview; leftOut: MappedRow[] };

function columnLabel(
  rows: string[][],
  hasHeader: boolean,
  index: number,
): string {
  const header = hasHeader ? rows[0]?.[index]?.trim() : "";
  return header ? header : `Column ${index + 1}`;
}

export function ImportPanel({
  accounts,
  currency = "GBP",
  numberFormat = DEFAULT_NUMBER_FORMAT,
  onImported,
}: {
  accounts: Account[];
  currency?: string;
  numberFormat?: NumberFormat;
  /**
   * Called with the batch when an import leaves rows without a category; set
   * only when AI suggestions are on. The dialog does not wait on it.
   */
  onImported?: (batchId: string) => Promise<void>;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  // The import flow runs in a modal: picking a file opens it, finishing (or
  // cancelling) closes it and leaves just the ledger.
  const [open, setOpen] = useState(false);
  const [fileName, setFileName] = useState<string | null>(null);
  const [rows, setRows] = useState<string[][]>([]);
  const [mapping, setMapping] = useState<ColumnMapping | null>(null);
  const [accountChoice, setAccountChoice] = useState<string>(
    accounts[0]?.id ?? NEW_ACCOUNT,
  );
  const [newAccountName, setNewAccountName] = useState("");
  // What the corner toast says: how an import went when there is no balance
  // to ask for, or that the balance was saved.
  const [toast, setToast] = useState<string | null>(null);
  // The step shown once an import has written rows: its result, and the
  // balance it asks for.
  const [balanceStep, setBalanceStep] = useState<{
    summary: string;
    accountName: string;
    prompt: BalancePrompt;
  } | null>(null);
  // The Import control: where focus goes back to when the step closes.
  const fileInput = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  // When the preview flags duplicates, we hold them here to confirm; `skip`
  // holds the data-row indexes the user has chosen to skip (default: all
  // flagged).
  const [confirm, setConfirm] = useState<Review | null>(null);
  const [skip, setSkip] = useState<Set<number>>(new Set());
  const [leaveOut, setLeaveOut] = useState<LeaveOutRule | null>(null);
  // The preview row whose kept columns are showing. Starts on the first row,
  // so what "Also keep" saves is visible without hunting for it.
  const [openRow, setOpenRow] = useState<number | null>(0);
  // The one setting open for editing. Every setting starts folded to a
  // summary line, except Columns when the guess left rows unreadable.
  const [openSetting, setOpenSetting] = useState<Setting | null>(null);

  const columnCount = useMemo(
    () => rows.reduce((max, row) => Math.max(max, row.length), 0),
    [rows],
  );

  const preview = useMemo(
    () => (mapping ? mapRows(rows, mapping) : []),
    [rows, mapping],
  );
  const valid = preview.filter((row) => row.errors.length === 0);
  const validCount = valid.length;
  const errorCount = preview.length - validCount;
  const leftOut = valid.filter((row) => isLeftOut(row, leaveOut));
  const importCount = validCount - leftOut.length;
  const filledCount = valid.filter(
    (row) => row.isDescriptionFromFallback,
  ).length;
  // Keyed on the column, not the rule: ticking a value must not recount the
  // file.
  const leaveOutColumn = leaveOut?.column ?? null;
  const hasHeader = mapping?.hasHeader ?? true;
  const leaveOutValues = useMemo(
    () =>
      leaveOutColumn === null
        ? null
        : columnValues(rows, leaveOutColumn, hasHeader),
    [rows, leaveOutColumn, hasHeader],
  );

  const onFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    // Allow re-picking the same file after a cancel.
    event.target.value = "";
    setToast(null);
    setError(null);
    if (!file) return;

    // Reject oversized files before reading them: the whole CSV is held in
    // memory here and then posted to the server action as JSON, so this is the
    // cap that keeps both bounded.
    if (file.size > MAX_IMPORT_FILE_BYTES) {
      setRows([]);
      setMapping(null);
      setError(
        `That file is ${(file.size / (1024 * 1024)).toFixed(1)}MB — the limit is ${MAX_IMPORT_FILE_MB}MB. Export a shorter date range and import it in a few goes.`,
      );
      setOpen(true);
      return;
    }

    const text = await file.text();
    const parsed = parseCsv(text);
    const [headerRow] = parsed;
    if (!headerRow) {
      setRows([]);
      setMapping(null);
      setError("That file has no rows.");
      setOpen(true);
      return;
    }
    if (parsed.length > MAX_IMPORT_ROWS) {
      setRows([]);
      setMapping(null);
      setError(
        `That file has ${parsed.length.toLocaleString()} rows — the limit is ${MAX_IMPORT_ROWS.toLocaleString()} per import. Export a shorter date range and import it in a few goes.`,
      );
      setOpen(true);
      return;
    }
    setFileName(file.name);
    setRows(parsed);
    const guess = guessMapping(headerRow, parsed.slice(1));
    setMapping(guess);
    setLeaveOut(guessLeaveOut(headerRow, parsed.slice(1)));
    setOpenRow(0);
    setOpenSetting(
      mapRows(parsed, guess).some((row) => row.errors.length > 0)
        ? "columns"
        : null,
    );
    setOpen(true);
  };

  const closeModal = useCallback(() => {
    setOpen(false);
    setConfirm(null);
    setFileName(null);
    setRows([]);
    setMapping(null);
    setLeaveOut(null);
    setError(null);
  }, []);

  // Escape closes the topmost layer: the duplicates confirm first, then the
  // import modal itself.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setConfirm((c) => {
        if (c) return null;
        closeModal();
        return null;
      });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, closeModal]);

  // The success toast announces the result, then gets out of the way.
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 6000);
    return () => clearTimeout(timer);
  }, [toast]);

  // Closing the step never touches the import, which is already saved.
  const closeBalanceStep = useCallback((saved?: string) => {
    setBalanceStep(null);
    if (saved) setToast(saved);
    fileInput.current?.focus();
  }, []);

  const patchMapping = (patch: Partial<ColumnMapping>) =>
    setMapping((current) => (current ? { ...current, ...patch } : current));

  const toggleExtraColumn = (index: number) =>
    setMapping((current) => {
      if (!current) return current;
      const kept = new Set(current.extraColumns ?? []);
      if (kept.has(index)) kept.delete(index);
      else kept.add(index);
      return {
        ...current,
        extraColumns: Array.from(kept).sort((a, b) => a - b),
      };
    });

  const accountArgs = () => ({
    accountId: accountChoice === NEW_ACCOUNT ? null : accountChoice,
    newAccountName: accountChoice === NEW_ACCOUNT ? newAccountName : null,
  });

  const commit = async (skipIndexes: number[]) => {
    if (!mapping) return;
    const res = await commitImport({
      ...accountArgs(),
      rows,
      mapping,
      skipIndexes,
      fileName,
    });
    // The import is saved: close the modal flow and refresh the ledger. With
    // rows written, the balance step says how it went and asks for the
    // account's balance; with none, the toast alone carries the result.
    closeModal();
    if (res.balancePrompt) {
      setBalanceStep({
        summary: importSummary(res),
        accountName: res.accountName,
        prompt: res.balancePrompt,
      });
    } else {
      setToast(importSummary(res));
    }
    router.refresh();
    if (onImported && res.batchId && res.uncategorised > 0) {
      void onImported(res.batchId);
    }
  };

  const onImport = () => {
    if (!mapping) return;
    setError(null);
    setToast(null);
    startTransition(async () => {
      try {
        const pv = await previewImport({ ...accountArgs(), rows, mapping });
        if (pv.duplicates.length === 0 && leftOut.length === 0) {
          await commit([]);
        } else {
          // Default to skipping every flagged duplicate and every left-out
          // row; the user unticks any they want imported after all.
          setSkip(
            new Set([
              ...pv.duplicates.map((d) => d.index),
              ...leftOut.map((row) => row.index),
            ]),
          );
          setConfirm({ preview: pv, leftOut });
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : "Import failed");
      }
    });
  };

  const setSkipped = (indexes: number[], skipped: boolean) =>
    setSkip((prev) => {
      const next = new Set(prev);
      for (const index of indexes) {
        if (skipped) next.add(index);
        else next.delete(index);
      }
      return next;
    });

  const toggleSkip = (index: number) =>
    setSkip((prev) => {
      const next = new Set(prev);
      if (next.has(index)) next.delete(index);
      else next.add(index);
      return next;
    });

  const onConfirm = () => {
    setError(null);
    startTransition(async () => {
      try {
        await commit(Array.from(skip));
      } catch (err) {
        setError(err instanceof Error ? err.message : "Import failed");
      }
    });
  };

  const leftOutIndexes = new Set(confirm?.leftOut.map((row) => row.index));
  const reviewDuplicates = (confirm?.preview.duplicates ?? []).filter(
    (d) => !leftOutIndexes.has(d.index),
  );

  const columnOptions = Array.from(
    { length: columnCount },
    (_, index) => index,
  );
  const label = (index: number): string => columnLabel(rows, hasHeader, index);
  const toggleSetting = (setting: Setting) =>
    setOpenSetting((current) => (current === setting ? null : setting));
  const fallbackColumn = mapping?.fallbackDescriptionColumn ?? null;

  const columnsSummary = mapping
    ? [
        label(mapping.dateColumn),
        fallbackColumn === null
          ? label(mapping.descriptionColumn)
          : `${label(mapping.descriptionColumn)}, else ${label(fallbackColumn)}`,
        label(mapping.amountColumn),
        DATE_FORMAT_SHORT[mapping.dateFormat],
        ...(hasHeader ? [] : ["no header row"]),
      ].join(" · ")
    : "";

  const core = mapping
    ? [mapping.dateColumn, mapping.descriptionColumn, mapping.amountColumn]
    : [];
  const kept = (mapping?.extraColumns ?? [])
    .filter((i) => !core.includes(i))
    .map(label);
  const detailsSummary =
    kept.length === 0
      ? "Keeping no other columns"
      : `Keeping ${kept.length} column${kept.length === 1 ? "" : "s"}: ${kept
          .slice(0, SUMMARY_COLUMNS)
          .join(", ")}${
          kept.length > SUMMARY_COLUMNS
            ? `, +${kept.length - SUMMARY_COLUMNS}`
            : ""
        }`;

  const skippedKinds = (leaveOut?.values ?? []).map((value) => {
    const count = leftOut.filter(
      (row) => (row.raw[leaveOut?.column ?? -1] ?? "").trim() === value,
    ).length;
    return `${value} (${count})`;
  });
  const skippingSummary =
    openSetting === "skipping"
      ? SKIP_REASON
      : skippedKinds.length > 0
        ? `${skippedKinds.join(", ")} — ${SKIP_REASON.toLowerCase()}`
        : "Nothing skipped";

  const today = new Date();

  const accountReady =
    accountChoice !== NEW_ACCOUNT || newAccountName.trim().length > 0;
  // Spelled out wherever the import is described, so a wrong default account
  // gets noticed before committing.
  const destinationName =
    accountChoice === NEW_ACCOUNT
      ? newAccountName.trim() || "a new current account"
      : (accounts.find((a) => a.id === accountChoice)?.name ?? "");

  return (
    <>
      <FileRow>
        <HiddenFile
          ref={fileInput}
          type="file"
          accept=".csv,text/csv"
          aria-label="Import statement"
          onChange={onFile}
        />
        <FileButton aria-hidden>Import…</FileButton>
      </FileRow>

      {open && (
        <Overlay
          onClick={(e) => {
            if (e.target === e.currentTarget) closeModal();
          }}
        >
          <ImportDialog open aria-label="Import a statement">
            <DialogTitle>Import a statement</DialogTitle>
            {fileName && (
              <FileName>
                {fileName}
                {preview.length > 0
                  ? ` · ${preview.length.toLocaleString()} rows`
                  : ""}
              </FileName>
            )}
            {error && <Note>{error}</Note>}

            {mapping && (
              <ModalBody>
                <DestinationCard>
                  <Label>Import into</Label>
                  <DestinationLine>
                    <Select
                      value={accountChoice}
                      onChange={(e) => setAccountChoice(e.target.value)}
                    >
                      {accounts.map((account) => (
                        <option key={account.id} value={account.id}>
                          {account.name}
                        </option>
                      ))}
                      <option value={NEW_ACCOUNT}>+ New account…</option>
                    </Select>
                    {accountChoice === NEW_ACCOUNT && (
                      <Input
                        value={newAccountName}
                        onChange={(e) => setNewAccountName(e.target.value)}
                        placeholder="e.g. Current account"
                        aria-label="New account name"
                      />
                    )}
                  </DestinationLine>
                </DestinationCard>

                <SettingList>
                  <SettingRow
                    label="Columns"
                    summary={columnsSummary}
                    isOpen={openSetting === "columns"}
                    onToggle={() => toggleSetting("columns")}
                  >
                    <CheckRow>
                      <Checkbox
                        checked={mapping.hasHeader}
                        onChange={(e) =>
                          patchMapping({ hasHeader: e.target.checked })
                        }
                      />
                      First row is a header
                    </CheckRow>
                    <MapGrid>
                      <ColumnSelect
                        label="Date"
                        value={mapping.dateColumn}
                        options={columnOptions}
                        optionLabel={label}
                        onChange={(i) => patchMapping({ dateColumn: i })}
                      />
                      <ColumnSelect
                        label="Description"
                        value={mapping.descriptionColumn}
                        options={columnOptions}
                        optionLabel={label}
                        onChange={(i) => patchMapping({ descriptionColumn: i })}
                      />
                      <Field>
                        <Label>If description is empty, use</Label>
                        <Select
                          value={fallbackColumn ?? NO_COLUMN}
                          onChange={(e) =>
                            patchMapping({
                              fallbackDescriptionColumn:
                                e.target.value === NO_COLUMN
                                  ? null
                                  : Number(e.target.value),
                            })
                          }
                        >
                          <option value={NO_COLUMN}>— leave it empty —</option>
                          {columnOptions
                            .filter((i) => i !== mapping.descriptionColumn)
                            .map((i) => (
                              <option key={i} value={i}>
                                {label(i)}
                              </option>
                            ))}
                        </Select>
                      </Field>
                      <ColumnSelect
                        label="Amount"
                        value={mapping.amountColumn}
                        options={columnOptions}
                        optionLabel={label}
                        onChange={(i) => patchMapping({ amountColumn: i })}
                      />
                      <Field>
                        <Label>Date format</Label>
                        <Select
                          value={mapping.dateFormat}
                          onChange={(e) => {
                            const format = DATE_FORMATS.find(
                              (f) => f === e.target.value,
                            );
                            if (format) patchMapping({ dateFormat: format });
                          }}
                        >
                          {DATE_FORMATS.map((fmt) => (
                            <option key={fmt} value={fmt}>
                              {DATE_FORMAT_LABEL[fmt]}
                            </option>
                          ))}
                        </Select>
                      </Field>
                    </MapGrid>
                  </SettingRow>

                  <SettingRow
                    label="Details"
                    summary={detailsSummary}
                    isOpen={openSetting === "details"}
                    onToggle={() => toggleSetting("details")}
                  >
                    <KeepRow>
                      {columnOptions
                        .filter((i) => !core.includes(i))
                        .map((i) => (
                          <CheckRow key={i}>
                            <Checkbox
                              checked={
                                mapping.extraColumns?.includes(i) ?? false
                              }
                              onChange={() => toggleExtraColumn(i)}
                            />
                            {label(i)}
                          </CheckRow>
                        ))}
                    </KeepRow>
                    <Note>
                      Ticked columns show under each transaction's Details in
                      the ledger. The rest are discarded.
                    </Note>
                  </SettingRow>

                  <SettingRow
                    label="Skipping"
                    summary={skippingSummary}
                    isOpen={openSetting === "skipping"}
                    onToggle={() => toggleSetting("skipping")}
                  >
                    <Field>
                      <Label>Kind of row is in</Label>
                      <NarrowSelect
                        value={leaveOut?.column ?? NO_COLUMN}
                        onChange={(e) =>
                          setLeaveOut(
                            e.target.value === NO_COLUMN
                              ? null
                              : { column: Number(e.target.value), values: [] },
                          )
                        }
                      >
                        <option value={NO_COLUMN}>— skip nothing —</option>
                        {columnOptions.map((i) => (
                          <option key={i} value={i}>
                            {label(i)}
                          </option>
                        ))}
                      </NarrowSelect>
                    </Field>
                    {leaveOut && leaveOutValues && (
                      <KeepRow>
                        {leaveOutValues.map(({ value, count }) => (
                          <CheckRow key={value}>
                            <Checkbox
                              checked={leaveOut.values.includes(value)}
                              onChange={(e) =>
                                setLeaveOut({
                                  ...leaveOut,
                                  values: e.target.checked
                                    ? [...leaveOut.values, value]
                                    : leaveOut.values.filter(
                                        (v) => v !== value,
                                      ),
                                })
                              }
                            />
                            {value} ({count})
                          </CheckRow>
                        ))}
                      </KeepRow>
                    )}
                    {leaveOut && !leaveOutValues && (
                      <Note>
                        That column has too many different values to pick from —
                        choose one that holds a kind of row, like Type.
                      </Note>
                    )}
                  </SettingRow>
                </SettingList>

                <div>
                  <PreviewScroll>
                    <Table>
                      <thead>
                        <tr>
                          <Th>Date</Th>
                          <Th>Description</Th>
                          <ThNum>Amount</ThNum>
                          <Th>
                            <VisuallyHidden>Status</VisuallyHidden>
                          </Th>
                          <ThToggle>
                            <VisuallyHidden>Details</VisuallyHidden>
                          </ThToggle>
                        </tr>
                      </thead>
                      <tbody>
                        {preview.slice(0, PREVIEW_LIMIT).map((row) => {
                          const bad = row.errors.length > 0;
                          const out = !bad && isLeftOut(row, leaveOut);
                          const isOpen = openRow === row.index;
                          return (
                            <Fragment key={row.index}>
                              <PreviewRow $isOpen={isOpen}>
                                <Td $bad={bad || out}>
                                  {row.date
                                    ? shortDate(dayLabel(row.date), today)
                                    : "—"}
                                </Td>
                                <Td $bad={bad || out} $isStruck={out}>
                                  {row.description || "—"}
                                </Td>
                                <TdNum $bad={bad || out}>
                                  {row.amount === null
                                    ? "—"
                                    : formatAmount(
                                        currency,
                                        row.amount,
                                        numberFormat,
                                      )}
                                </TdNum>
                                <Tag>
                                  {bad
                                    ? row.errors.join(", ")
                                    : out
                                      ? "Skipped"
                                      : ""}
                                </Tag>
                                <Td>
                                  {row.extra && (
                                    <DetailsToggle
                                      type="button"
                                      aria-expanded={isOpen}
                                      onClick={() =>
                                        setOpenRow(isOpen ? null : row.index)
                                      }
                                    >
                                      Details
                                    </DetailsToggle>
                                  )}
                                </Td>
                              </PreviewRow>
                              {isOpen && row.extra && (
                                <tr>
                                  <DetailSpacer />
                                  <DetailTd colSpan={4}>
                                    <DetailCard $notchRight={DETAIL_NOTCH}>
                                      <ExtraColumns extra={row.extra} />
                                    </DetailCard>
                                  </DetailTd>
                                </tr>
                              )}
                            </Fragment>
                          );
                        })}
                      </tbody>
                    </Table>
                  </PreviewScroll>
                  <Summary>
                    <strong>{importCount} to import</strong>
                    {leftOut.length > 0 ? `, ${leftOut.length} skipped` : ""}
                    {filledCount > 0 && fallbackColumn !== null
                      ? `, ${filledCount} described from ${label(fallbackColumn)}`
                      : ""}
                    {errorCount > 0 ? `, ${errorCount} can't be read` : ""}.
                  </Summary>
                </div>

                <DialogActions>
                  <Button variant="outline" type="button" onClick={closeModal}>
                    Cancel
                  </Button>
                  <Button
                    type="button"
                    onClick={onImport}
                    disabled={pending || validCount === 0 || !accountReady}
                  >
                    {pending
                      ? "Importing…"
                      : leftOut.length > 0
                        ? `Review ${leftOut.length} skipped, then import`
                        : `Import ${validCount} transactions into ${destinationName}`}
                  </Button>
                </DialogActions>
              </ModalBody>
            )}
          </ImportDialog>
        </Overlay>
      )}

      {balanceStep && (
        <BalanceStep
          summary={balanceStep.summary}
          accountName={balanceStep.accountName}
          prompt={balanceStep.prompt}
          today={today}
          currency={currency}
          numberFormat={numberFormat}
          onClose={closeBalanceStep}
        />
      )}

      {toast && (
        <Toast aria-live="polite">
          <p>{toast}</p>
        </Toast>
      )}

      {confirm && (
        <ConfirmOverlay
          onClick={(e) => {
            if (e.target === e.currentTarget) setConfirm(null);
          }}
        >
          <ImportDialog open aria-label="Check before importing">
            <DialogTitle>Check before importing</DialogTitle>
            {confirm.leftOut.length > 0 && (
              <LeftOutList
                rows={confirm.leftOut}
                skip={skip}
                onToggle={toggleSkip}
                onSetAll={setSkipped}
              />
            )}
            {reviewDuplicates.length > 0 && (
              <>
                <SectionHead>Possible duplicates</SectionHead>
                <Note>
                  {reviewDuplicates.length} row(s) look like transactions
                  already imported into <strong>{destinationName}</strong>.
                  Ticked rows will be skipped — untick any that are genuinely
                  separate.
                </Note>
                <DupList>
                  {reviewDuplicates.map((d) => (
                    <DupRow key={d.index}>
                      <Checkbox
                        checked={skip.has(d.index)}
                        onChange={() => toggleSkip(d.index)}
                      />
                      {d.date.slice(0, 10)} · {d.description} ·{" "}
                      {d.amount.toFixed(2)}
                    </DupRow>
                  ))}
                </DupList>
              </>
            )}
            <DialogActions>
              <Button
                variant="outline"
                type="button"
                onClick={() => setConfirm(null)}
              >
                Cancel
              </Button>
              <Button type="button" onClick={onConfirm} disabled={pending}>
                {pending
                  ? "Importing…"
                  : `Import ${confirm.preview.validCount - skip.size}${
                      skip.size > 0 ? `, skip ${skip.size}` : ""
                    }`}
              </Button>
            </DialogActions>
          </ImportDialog>
        </ConfirmOverlay>
      )}
    </>
  );
}

// How an import went, in the one sentence the toast and the balance step
// both say.
const importSummary = (result: ImportResult): string =>
  [
    `Imported ${result.imported} into ${result.accountName}`,
    result.autoCategorised > 0 && `${result.autoCategorised} auto-categorised`,
    result.skipped > 0 && `skipped ${result.skipped}`,
    result.invalid > 0 && `${result.invalid} invalid`,
  ]
    .filter(Boolean)
    .join(", ")
    .concat(".");

const SAVE_FAILED =
  "The balance could not be saved. Try again, or update it on the Balance page.";

const FOCUSABLE = "button, input";

// The step an import ends on: it says how the import went, then asks for the
// account's balance in the month the statement ran to, so Balance is updated
// in the same go. The import is saved before this shows; Not now and Esc only
// close it. Nothing is written until Save.
function BalanceStep({
  summary,
  accountName,
  prompt,
  today,
  currency,
  numberFormat,
  onClose,
}: {
  summary: string;
  accountName: string;
  prompt: BalancePrompt;
  today: Date;
  currency: string;
  numberFormat: NumberFormat;
  /** Called with what to say when the balance was saved, with nothing when not. */
  onClose: (saved?: string) => void;
}) {
  const copy = balanceStepCopy({
    prompt,
    accountName,
    today,
    currency,
    numberFormat,
  });
  const [typed, setTyped] = useState(
    prompt.existing ? editableBalance(prompt.existing.value, numberFormat) : "",
  );
  const [error, setError] = useState<string | null>(null);
  const [isSaving, startSaving] = useTransition();
  const dialog = useRef<HTMLDialogElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const titleId = useId();
  const summaryId = useId();
  const existingId = useId();
  const hintId = useId();
  const errorId = useId();
  const describedBy = [error && errorId, copy.existing && existingId, hintId]
    .filter(Boolean)
    .join(" ");

  // Focus moves into the step, on the one field it has, with a value already
  // there selected so typing replaces it.
  useEffect(() => {
    field.current?.focus();
    field.current?.select();
  }, []);

  // Esc closes; Tab stays inside, as the step is modal.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
        return;
      }
      if (event.key !== "Tab") return;
      const stops = Array.from(
        dialog.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [],
      );
      const first = stops[0];
      const last = stops[stops.length - 1];
      if (!first || !last) return;
      const isInside = dialog.current?.contains(document.activeElement);
      if (event.shiftKey && (document.activeElement === first || !isInside)) {
        event.preventDefault();
        last.focus();
      } else if (
        !event.shiftKey &&
        (document.activeElement === last || !isInside)
      ) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  const save = (event: FormEvent) => {
    event.preventDefault();
    if (isSaving) return;
    const read = readBalance(typed, prompt.kind, currency, numberFormat);
    if (!read.ok) {
      setError(read.reason);
      field.current?.focus();
      return;
    }
    setError(null);
    startSaving(async () => {
      try {
        const outcome = await saveBalanceAfterImport({
          accountId: prompt.accountId,
          year: prompt.year,
          month: prompt.month,
          value: read.value,
        });
        if (outcome.ok) onClose(copy.saved);
        else setError(outcome.reason);
      } catch {
        setError(SAVE_FAILED);
      }
    });
  };

  return (
    <Overlay>
      <StepDialog
        ref={dialog}
        open
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={summaryId}
      >
        <Kicker>Import saved</Kicker>
        <DialogTitle id={titleId}>{copy.title}</DialogTitle>
        <Summary id={summaryId}>{summary}</Summary>
        <StepForm onSubmit={save} noValidate>
          <Field>
            <Label>{copy.label}</Label>
            <AmountInput
              ref={field}
              value={typed}
              onChange={(event) => setTyped(event.target.value)}
              inputMode="decimal"
              autoComplete="off"
              placeholder="0.00"
              aria-invalid={error ? true : undefined}
              aria-describedby={describedBy}
            />
          </Field>
          {error && (
            <ErrorText id={errorId} role="alert">
              {error}
            </ErrorText>
          )}
          {copy.existing && <Note id={existingId}>{copy.existing}</Note>}
          <Note id={hintId}>{copy.hint}</Note>
          <DialogActions>
            <Button variant="outline" type="button" onClick={() => onClose()}>
              Not now
            </Button>
            <Button type="submit" aria-disabled={isSaving}>
              {isSaving ? "Saving…" : "Save"}
            </Button>
          </DialogActions>
        </StepForm>
      </StepDialog>
    </Overlay>
  );
}

// A statement row's date as YYYY-MM-DD, or a dash for a row whose date did
// not parse.
const dayLabel = (date: Date | null): string =>
  date ? date.toISOString().slice(0, 10) : "—";

const rowLine = (row: MappedRow): string =>
  `${dayLabel(row.date)} · ${row.description || "—"}`;

// The rows the skip rule matched, shown before anything is written. Pairs that
// cancel (money into a pot and the matching money back out) are grouped, so
// "these net to nothing" is visible at a glance; rows with no opposite in the
// file are listed on their own, since those are the ones that did move money.
// Ticked rows stay out; unticking a pair brings both rows in.
function LeftOutList({
  rows,
  skip,
  onToggle,
  onSetAll,
}: {
  rows: MappedRow[];
  skip: Set<number>;
  onToggle: (index: number) => void;
  onSetAll: (indexes: number[], skipped: boolean) => void;
}) {
  const indexes = rows.map((row) => row.index);
  const isAllOut = indexes.every((index) => skip.has(index));
  // Memoised: every checkbox tick re-renders this list, and the rows only
  // change when the review opens.
  const { pairs, singles } = useMemo(() => pairOpposites(rows), [rows]);
  const singlesNet = singles.reduce((sum, row) => sum + (row.amount ?? 0), 0);

  return (
    <>
      <SectionHead>Skipped ({rows.length})</SectionHead>
      <Note>
        {pairs.length > 0 &&
          `${pairs.length} pair${pairs.length === 1 ? " cancels" : "s cancel"} out — money moved one way and back again. `}
        {singles.length > 0 &&
          `${singles.length} row${singles.length === 1 ? " has" : "s have"} no matching row in this file, together ${money(singlesNet)} ${singlesNet < 0 ? "out" : "in"}: money that stayed in a pot or came out of one. `}
        Ticked rows will not be imported — untick any you want in the ledger
        after all.
      </Note>
      <CheckRow>
        <Checkbox
          checked={isAllOut}
          onChange={() => onSetAll(indexes, !isAllOut)}
        />
        Skip all of them
      </CheckRow>
      <DupList>
        {pairs.map(([a, b]) => {
          const both = [a.index, b.index];
          const isOut = both.every((index) => skip.has(index));
          return (
            <PairGroup key={`${a.index}-${b.index}`}>
              <DupRow>
                <Checkbox
                  checked={isOut}
                  onChange={() => onSetAll(both, !isOut)}
                />
                Cancels out · nets £0.00
              </DupRow>
              {[a, b].map((row) => (
                <PairLine key={row.index}>
                  <span>{rowLine(row)}</span>
                  <span>{(row.amount ?? 0).toFixed(2)}</span>
                </PairLine>
              ))}
            </PairGroup>
          );
        })}
        {singles.map((row) => (
          <SingleRow key={row.index}>
            <Checkbox
              checked={skip.has(row.index)}
              onChange={() => onToggle(row.index)}
            />
            <span>{rowLine(row)}</span>
            <span>{(row.amount ?? 0).toFixed(2)}</span>
          </SingleRow>
        ))}
      </DupList>
    </>
  );
}

// One import setting: a label, what it is set to now, and a toggle that opens
// its controls in place beneath the summary.
function SettingRow({
  label,
  summary,
  isOpen,
  onToggle,
  children,
}: {
  label: string;
  summary: string;
  isOpen: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  return (
    <SettingItem $isOpen={isOpen}>
      <SettingLabel $isOpen={isOpen}>{label}</SettingLabel>
      <span>{summary}</span>
      <SettingToggle
        type="button"
        aria-expanded={isOpen}
        aria-label={`${isOpen ? "Done changing" : "Change"} ${label.toLowerCase()}`}
        onClick={onToggle}
      >
        {isOpen ? "Done ▾" : "Change ▸"}
      </SettingToggle>
      {isOpen && <SettingPanel>{children}</SettingPanel>}
    </SettingItem>
  );
}

function ColumnSelect({
  label,
  value,
  options,
  optionLabel,
  onChange,
}: {
  label: string;
  value: number;
  options: number[];
  optionLabel: (index: number) => string;
  onChange: (index: number) => void;
}) {
  return (
    <Field>
      <Label>{label}</Label>
      <Select value={value} onChange={(e) => onChange(Number(e.target.value))}>
        {options.map((i) => (
          <option key={i} value={i}>
            {optionLabel(i)}
          </option>
        ))}
      </Select>
    </Field>
  );
}
