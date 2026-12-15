// The ledger's filter drawer: date range, account, category and amount, on the
// shared Drawer chrome (centred dialog on desktop, bottom sheet on a phone).
//
// The drawer holds a draft and writes the URL once, on Apply. Six controls
// each navigating on change would round-trip the server six times to reach one
// state; the toolbar's search and the Show strip's pills stay live because they
// are single gestures.
"use client";

import { useEffect, useId, useRef, useState } from "react";
import styled from "styled-components";
import { Button } from "@/components/ui/Button";
import { Checkbox } from "@/components/ui/Checkbox";
import { DateField } from "@/components/ui/DateField";
import { Drawer, DrawerSection, Field } from "@/components/ui/Drawer";
import { categoryNamer } from "@/lib/categories/naming";
import { hoverFill } from "@/lib/pointer";
import type { LedgerCategory } from "@/lib/transactions/categories";
import { datePresets } from "@/lib/transactions/dateRanges";
import {
  changeFrom,
  type Draft,
  draftFrom,
  EMPTY_DRAFT,
  TRANSFERS,
} from "@/lib/transactions/filterDraft";
import type {
  LedgerChange,
  LedgerUrlQuery,
} from "@/lib/transactions/ledgerUrl";

const Input = styled.input`
  width: 100%;
  padding: ${({ theme }) => theme.spacing.sm}
    ${({ theme }) => theme.spacing.md};
  border: 1px solid ${({ theme }) => theme.colors.fieldBorder};
  border-radius: ${({ theme }) => theme.rounded.sm};
  background: ${({ theme }) => theme.colors.field};
  color: ${({ theme }) => theme.colors.ink};
  font-family: ${({ theme }) => theme.typography.bodyMd.family};
  font-size: 13px;
`;

const Select = styled.select`
  width: 100%;
  padding: ${({ theme }) => theme.spacing.sm}
    ${({ theme }) => theme.spacing.md};
  border: 1px solid ${({ theme }) => theme.colors.fieldBorder};
  border-radius: ${({ theme }) => theme.rounded.sm};
  background: ${({ theme }) => theme.colors.field};
  color: ${({ theme }) => theme.colors.ink};
  font-family: ${({ theme }) => theme.typography.bodyMd.family};
  font-size: 13px;
`;

const Pair = styled.div`
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: ${({ theme }) => theme.spacing.md};
`;

const Presets = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: ${({ theme }) => theme.spacing.sm};
`;

const PresetButton = styled.button`
  padding: ${({ theme }) => theme.spacing.xs}
    ${({ theme }) => theme.spacing.md};
  border: 1px solid ${({ theme }) => theme.colors.hairline};
  border-radius: ${({ theme }) => theme.rounded.full};
  background: ${({ theme }) => theme.colors.canvasSoft};
  color: ${({ theme }) => theme.colors.body};
  font-family: ${({ theme }) => theme.typography.bodyMd.family};
  font-size: 12px;
  cursor: pointer;

  &:hover {
    border-color: ${({ theme }) => theme.colors.hairlineStrong};
    color: ${({ theme }) => theme.colors.ink};
  }

  ${hoverFill}
`;

type Account = { id: string; name: string };

export function FilterDrawer({
  open,
  query,
  accounts,
  categories,
  transfersEnabled,
  onClose,
  onApply,
}: {
  open: boolean;
  query: LedgerUrlQuery;
  accounts: Account[];
  categories: LedgerCategory[];
  /** With transfers off there is nothing to filter for, so the option is hidden. */
  transfersEnabled: boolean;
  onClose: () => void;
  onApply: (change: LedgerChange) => void;
}) {
  const [draft, setDraft] = useState<Draft>(() => draftFrom(query));
  const uncategorizedId = useId();
  const nameOf = categoryNamer(categories);
  const toCheckId = useId();
  const pairsId = useId();
  const hiddenPairsId = useId();

  // Re-seed from the URL each time the drawer *opens*, so an abandoned edit is
  // discarded rather than waiting to surprise the next person to open it.
  //
  // Keyed on `open` alone, and `query` is deliberately read through a ref: it
  // is a fresh object on every server render, so depending on it would re-seed
  // mid-edit whenever a background revalidation landed — wiping whatever was
  // being typed.
  const queryRef = useRef(query);
  queryRef.current = query;

  useEffect(() => {
    if (open) setDraft(draftFrom(queryRef.current));
  }, [open]);

  const set = (patch: Partial<Draft>) =>
    setDraft((prev) => ({ ...prev, ...patch }));

  return (
    <Drawer
      open={open}
      eyebrow="Narrow the ledger"
      title="Filters"
      onClose={onClose}
      footer={
        <>
          <Button
            type="button"
            variant="outline"
            // The budget's counted filter has no control here, but it is a
            // chip and counts in the badge, so Clear all clears it too.
            onClick={() =>
              onApply({ ...changeFrom(EMPTY_DRAFT), countedIn: null })
            }
          >
            Clear all
          </Button>
          <Button type="button" onClick={() => onApply(changeFrom(draft))}>
            Apply
          </Button>
        </>
      }
    >
      {/* First, because it is the filter people reach for most — it moved in
          here from the toolbar, and lights its Show pill so it is never
          hidden state. */}
      <DrawerSection title="Status" defaultOpen>
        <Field label="Uncategorised only" htmlFor={uncategorizedId}>
          <Checkbox
            id={uncategorizedId}
            checked={draft.onlyUncategorized}
            onChange={(e) => set({ onlyUncategorized: e.target.checked })}
          />
        </Field>
        <Field label="To approve only" htmlFor={toCheckId}>
          <Checkbox
            id={toCheckId}
            checked={draft.onlyToCheck}
            onChange={(e) => set({ onlyToCheck: e.target.checked })}
          />
        </Field>
        {/* Two rows that cancel out across accounts: an untagged transfer
            reads as spending in one and income in the other. Without
            transfers there is nothing to tag them as. */}
        {transfersEnabled ? (
          <>
            <Field label="Possible transfers" htmlFor={pairsId}>
              <Checkbox
                id={pairsId}
                checked={draft.possibleTransfers}
                onChange={(e) => set({ possibleTransfers: e.target.checked })}
              />
            </Field>
            <Field label="Show hidden pairs" htmlFor={hiddenPairsId}>
              <Checkbox
                id={hiddenPairsId}
                checked={draft.possibleTransfers && draft.showHiddenPairs}
                disabled={!draft.possibleTransfers}
                onChange={(e) => set({ showHiddenPairs: e.target.checked })}
              />
            </Field>
          </>
        ) : null}
      </DrawerSection>

      <DrawerSection title="Date" defaultOpen>
        <Presets>
          {datePresets(new Date()).map((preset) => (
            <PresetButton
              key={preset.label}
              type="button"
              onClick={() => set({ from: preset.from, to: preset.to })}
            >
              {preset.label}
            </PresetButton>
          ))}
        </Presets>
        <Pair>
          {/* A half-typed date changes nothing; clearing all three parts
              drops that end of the range. */}
          <DateField
            wide
            legend="From"
            value={draft.from}
            onCommit={(iso) => {
              if (iso) set({ from: iso });
            }}
            onClear={() => set({ from: "" })}
          />
          <DateField
            wide
            legend="To"
            value={draft.to}
            onCommit={(iso) => {
              if (iso) set({ to: iso });
            }}
            onClear={() => set({ to: "" })}
          />
        </Pair>
      </DrawerSection>

      <DrawerSection title="Account" defaultOpen>
        <Select
          aria-label="Account"
          value={draft.accountId}
          onChange={(e) => set({ accountId: e.target.value })}
        >
          <option value="">Any account</option>
          {accounts.map((account) => (
            <option key={account.id} value={account.id}>
              {account.name}
            </option>
          ))}
        </Select>
      </DrawerSection>

      <DrawerSection title="Category" defaultOpen>
        <Select
          aria-label="Category"
          value={draft.category}
          onChange={(e) => set({ category: e.target.value })}
        >
          <option value="">Any category</option>
          {transfersEnabled ? (
            <option value={TRANSFERS}>Transfers</option>
          ) : null}
          {categories.map((category) => (
            <option key={category.id} value={category.id}>
              {nameOf(category)}
            </option>
          ))}
        </Select>
      </DrawerSection>

      {/* Amounts are signed in the ledger but matched on magnitude here, so a
          single pair of bounds covers "£40 either way" — see ledgerWhere. */}
      <DrawerSection title="Amount" defaultOpen>
        <Pair>
          <Field label="Minimum">
            <Input
              type="number"
              min="0"
              step="0.01"
              inputMode="decimal"
              value={draft.amountMin}
              onChange={(e) => set({ amountMin: e.target.value })}
            />
          </Field>
          <Field label="Maximum">
            <Input
              type="number"
              min="0"
              step="0.01"
              inputMode="decimal"
              value={draft.amountMax}
              onChange={(e) => set({ amountMax: e.target.value })}
            />
          </Field>
        </Pair>
      </DrawerSection>
    </Drawer>
  );
}
