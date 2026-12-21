// src/app/plan/IncomesTable.tsx
"use client";

import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import styled from "styled-components";
import { DrawerSection, Field } from "@/components/ui/Drawer";
import type { IncomeKind } from "@/lib/plan";
import type { SyncPlan } from "@/lib/plan/sync";
import { type TaxTreatment, taxTreatmentOf } from "@/lib/plan/tax";
import { formatAmount, type NumberFormat } from "@/lib/settings/currency";
import { createPlanIncome, updatePlanIncome } from "./actions";
import { NumberCell, SelectCell, TextCell } from "./EditableCell";
import { Empty, Err, Heading, Panel } from "./RecordPanel";
import { AddRowButton } from "./RowControls";
import { SummaryList, SummaryRow } from "./SummaryRow";
import { rowMarkerProps, SyncMarker } from "./SyncMarker";
import type { GrowthKind, SerializedPlanIncome } from "./serialized";

const INCOME_KINDS: IncomeKind[] = [
  "SALARY",
  "SELF_EMPLOYMENT",
  "STATE_PENSION",
  "DB_PENSION",
  "RENTAL",
  "OTHER",
];
const GROWTH_KINDS: GrowthKind[] = ["INFLATION", "FIXED", "NONE"];

const TAX_LABELS: Record<TaxTreatment, string> = {
  BEFORE_TAX: "Before tax",
  ALREADY_TAXED: "Already taxed",
  TAX_FREE: "Tax-free",
};
const TAX_NOTES: Record<TaxTreatment, string> = {
  BEFORE_TAX: "The plan takes income tax off it.",
  ALREADY_TAXED:
    "The plan uses it as it is, and taxes your other income on top of it.",
  TAX_FREE: "The plan uses it as it is.",
};

const TaxNote = styled.p`
  font-size: 12px;
  color: ${({ theme }) => theme.colors.dim};
  margin: 0;
`;

export function IncomeFields({ income }: { income: SerializedPlanIncome }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const tax = taxTreatmentOf(income);
  // What this kind of income is called when the plan takes no tax off it.
  const untaxed = taxTreatmentOf({ kind: income.kind, taxable: false });
  const taxNoteId = useId();

  const save = async (next: SerializedPlanIncome) => {
    setError(null);
    try {
      await updatePlanIncome({
        incomeId: next.id,
        label: next.label,
        kind: next.kind,
        annualAmount: next.annualAmount,
        startAge: next.startAge,
        endAge: next.endAge,
        growthKind: next.growthKind,
        growthPct: next.growthPct,
        taxable: next.taxable,
      });
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save");
      throw e;
    }
  };

  return (
    <>
      {error ? <Err>{error}</Err> : null}
      <DrawerSection title="Basics" defaultOpen>
        <Field label="Label">
          <TextCell
            value={income.label}
            onCommit={(v) => save({ ...income, label: v })}
          />
        </Field>
        <Field label="Kind">
          <SelectCell
            value={income.kind}
            options={INCOME_KINDS}
            onCommit={(v) => save({ ...income, kind: v })}
          />
        </Field>
        <Field label="Amount /yr">
          <NumberCell
            value={income.annualAmount}
            onCommit={(v) =>
              save({ ...income, annualAmount: v ?? income.annualAmount })
            }
          />
        </Field>
      </DrawerSection>
      <DrawerSection
        title="Timing"
        summary={`${income.startAge ?? "now"} → ${income.endAge ?? "plan end"}`}
      >
        <Field label="Start age (blank = from now)">
          <NumberCell
            value={income.startAge}
            nullable
            onCommit={(v) => save({ ...income, startAge: v })}
          />
        </Field>
        <Field label="End age (blank = end of plan)">
          <NumberCell
            value={income.endAge}
            nullable
            onCommit={(v) => save({ ...income, endAge: v })}
          />
        </Field>
      </DrawerSection>
      <DrawerSection
        title="Growth"
        summary={
          income.growthKind === "FIXED"
            ? `${income.growthPct ?? 0}%`
            : income.growthKind.toLowerCase().replace("_", " ")
        }
      >
        <Field label="Grows by">
          <SelectCell
            value={income.growthKind}
            options={GROWTH_KINDS}
            onCommit={(v) => save({ ...income, growthKind: v })}
          />
        </Field>
        {income.growthKind === "FIXED" ? (
          <Field label="Fixed growth %">
            <NumberCell
              value={income.growthPct}
              nullable
              step="0.1"
              onCommit={(v) => save({ ...income, growthPct: v })}
            />
          </Field>
        ) : null}
      </DrawerSection>
      <DrawerSection title="Tax" summary={TAX_LABELS[tax].toLowerCase()}>
        <Field label="This amount is">
          <SelectCell
            value={tax}
            describedBy={taxNoteId}
            options={["BEFORE_TAX", untaxed]}
            labels={TAX_LABELS}
            onCommit={(v) => save({ ...income, taxable: v === "BEFORE_TAX" })}
          />
        </Field>
        <TaxNote id={taxNoteId}>{TAX_NOTES[tax]}</TaxNote>
      </DrawerSection>
    </>
  );
}

export function IncomesTable({
  incomes,
  currency,
  numberFormat,
  syncPreview,
  onOpen,
  onCreated,
}: {
  incomes: SerializedPlanIncome[];
  currency: string;
  numberFormat: NumberFormat;
  syncPreview: SyncPlan;
  onOpen: (id: string) => void;
  /** Opens a row this table just created, which closing untouched discards. */
  onCreated: (id: string) => void;
}) {
  const router = useRouter();
  const add = async () => {
    const id = await createPlanIncome();
    // Select before refreshing, not after: router.refresh() runs inside a
    // React transition, and a setState queued behind it waits on the server
    // round trip it starts. The selection does not depend on that payload.
    onCreated(id);
    router.refresh();
  };
  const span = (i: SerializedPlanIncome) =>
    `age ${i.startAge ?? "now"}→${i.endAge ?? "end"}`;

  return (
    <Panel>
      <Heading>Income</Heading>
      {incomes.length === 0 ? (
        <Empty>No income yet.</Empty>
      ) : (
        <SummaryList>
          {incomes.map((i) => (
            <SummaryRow
              key={i.id}
              primary={i.label}
              secondary={`${formatAmount(currency, i.annualAmount, numberFormat)}/yr · ${span(i)}`}
              marker={
                <SyncMarker
                  {...rowMarkerProps(
                    i.id,
                    syncPreview,
                    currency,
                    numberFormat,
                    {
                      value: i.annualAmount,
                      flow: null,
                    },
                  )}
                />
              }
              onOpen={() => onOpen(i.id)}
            />
          ))}
        </SummaryList>
      )}
      <AddRowButton label="Add income" onAdd={add} />
    </Panel>
  );
}
