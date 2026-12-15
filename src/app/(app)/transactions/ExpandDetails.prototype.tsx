// PROTOTYPE — throwaway, on the prototype/expand-details branch only; never
// merge to master.
//
// Question: how should the ledger show every row's details at once?
// Three variants on the real /transactions page, switched with ?variant=1|2|3
// and the floating bar; the Show strip's Details chip (?details=1) turns the
// view on. Variant 3's ticked columns ride in ?cols=Type,Reference.
//   1. Read-only DetailCard under every row that has kept columns or a note.
//   2. One compact details line under the description.
//   3. Kept columns as real table columns (folded into a line on a phone).
"use client";

import { useSearchParams } from "next/navigation";
import styled from "styled-components";
import { PrototypeSwitcher } from "@/components/prototype/PrototypeSwitcher";
import type { LedgerTransaction } from "@/lib/transactions/server";
import { ExtraColumns } from "./ExtraColumns";

export const VARIANTS = [
  { key: "1", name: "Cards on every row" },
  { key: "2", name: "Details line" },
  { key: "3", name: "Kept columns" },
];

export type ExpandDetails = {
  variant: string;
  isDetailsOn: boolean;
  /** Variant 3's ticked kept columns, or null when none were chosen (all). */
  tickedColumns: string[] | null;
};

export function useExpandDetails(): ExpandDetails {
  const searchParams = useSearchParams();
  const cols = searchParams.get("cols");
  return {
    variant: searchParams.get("variant") ?? "1",
    isDetailsOn: searchParams.get("details") === "1",
    tickedColumns: cols === null ? null : cols.split(",").filter(Boolean),
  };
}

export const hasDetails = (tx: LedgerTransaction) =>
  Boolean(tx.note) || (tx.extra !== null && Object.keys(tx.extra).length > 0);

/** Every kept column name across the rows on this page, in first-seen order. */
export function keptColumnNames(rows: LedgerTransaction[]): string[] {
  const names = new Set<string>();
  for (const tx of rows) {
    for (const key of Object.keys(tx.extra ?? {})) names.add(key);
  }
  return [...names];
}

/** The kept columns variant 3 shows as table columns: ticked, else all. */
export const shownColumns = (
  details: ExpandDetails,
  allNames: string[],
): string[] => {
  if (details.variant !== "3" || !details.isDetailsOn) return [];
  if (details.tickedColumns === null) return allNames;
  return allNames.filter((name) => details.tickedColumns?.includes(name));
};

// The note as read-only text in a card: body copy in ink, keeping the line
// breaks the user typed.
export const NoteText = styled.p`
  margin: 0;
  font-family: ${({ theme }) => theme.typography.bodyMd.family};
  font-size: ${({ theme }) => theme.typography.bodyMd.size};
  line-height: ${({ theme }) => theme.typography.bodyMd.lineHeight};
  color: ${({ theme }) => theme.colors.ink};
  white-space: pre-line;
`;

// Variant 2's line under the description: quieter than the description and
// never in its weight (the phone sets the description at 600).
const Line = styled.div<{ $phoneOnly?: boolean }>`
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  column-gap: ${({ theme }) => theme.spacing.lg};
  row-gap: ${({ theme }) => theme.spacing.xxs};
  margin-top: ${({ theme }) => theme.spacing.xxs};
  font-size: 13px;
  font-weight: 400;
  line-height: 1.45;

  /* The pairs flow in this line, not in a wrapping list of their own. */
  > div {
    display: contents;
  }

  ${({ $phoneOnly }) =>
    $phoneOnly &&
    `
      @media (min-width: 768px) {
        display: none;
      }
    `}
`;

const LineNote = styled.span`
  color: ${({ theme }) => theme.colors.body};
`;

/** One compact read-only line: the note, then the kept columns as KEY value. */
export function DetailsLine({
  note,
  extra,
  phoneOnly = false,
}: {
  note: string | null;
  extra: Record<string, string> | null;
  phoneOnly?: boolean;
}) {
  const hasExtra = extra !== null && Object.keys(extra).length > 0;
  if (!note && !hasExtra) return null;
  return (
    <Line $phoneOnly={phoneOnly}>
      {note ? <LineNote>{note}</LineNote> : null}
      {hasExtra ? <ExtraColumns extra={extra} /> : null}
    </Line>
  );
}

/** Picks out the named kept columns, or null when the row holds none of them. */
export function pickColumns(
  extra: Record<string, string> | null,
  names: string[],
): Record<string, string> | null {
  if (!extra) return null;
  const picked = Object.fromEntries(
    Object.entries(extra).filter(([key]) => names.includes(key)),
  );
  return Object.keys(picked).length > 0 ? picked : null;
}

export function ExpandDetailsSwitcher() {
  return <PrototypeSwitcher variants={VARIANTS} />;
}
