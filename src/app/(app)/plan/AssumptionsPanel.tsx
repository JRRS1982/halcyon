// src/app/plan/AssumptionsPanel.tsx
"use client";

import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import styled from "styled-components";
import { DateField } from "@/components/ui/DateField";
import { InfoTip } from "@/components/ui/InfoTip";
import type { Regime } from "@/lib/tax/types";
import { updatePlanAssumptions } from "./actions";
import { BoolCell, NumberCell, SelectCell } from "./EditableCell";
import type { SerializedPlanAssumptions } from "./serialized";

const TAX_REGIMES: Regime[] = ["RUK", "SCOTLAND"];
// HMRC says "rest of UK"; the stored enum still does. But that is a term you
// have to be taught, and "UK" alone invites a Scottish user to pick it — so
// the label names the countries instead and nobody has to know which way the
// carve-out runs.
const TAX_REGIME_LABELS: Record<Regime, string> = {
  RUK: "England, Wales and NI",
  SCOTLAND: "Scotland",
};

const Panel = styled.section.attrs({ "data-panel": "" })`
  border-top: 1px solid ${({ theme }) => theme.colors.ink};
  padding: ${({ theme }) => theme.spacing.lg} 0;
  display: grid;
  gap: ${({ theme }) => theme.spacing.md};
`;
const Heading = styled.h2.attrs({ "data-panel-title": "" })`
  font-family: ${({ theme }) => theme.typography.displayLg.family};
  font-size: ${({ theme }) => theme.typography.displayLg.size};
  font-weight: ${({ theme }) => theme.typography.displayLg.weight};
  color: ${({ theme }) => theme.colors.ink};
  margin: 0;
`;
// The assumptions are a form you write on, not a row of white boxes: each value
// sits on a recessed strip of the page's deeper paper, ruled underneath in the
// accent, so the panel reads as one set of entries and the eye finds the
// numbers. Reaches into the shared cells (and the date-of-birth parts) from
// here, so only this panel takes the look.
const Grid = styled.div`
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(190px, 1fr));
  gap: ${({ theme }) => theme.spacing.lg} ${({ theme }) => theme.spacing.xl};
  align-items: end;

  & input:not([type="checkbox"]),
  & select {
    min-height: 36px;
    padding: ${({ theme }) => theme.spacing.sm};
    border: 0;
    border-bottom: 2px solid ${({ theme }) => theme.colors.accent};
    border-radius: 0;
    background-color: ${({ theme }) => theme.colors.canvasSoft};
    color: ${({ theme }) => theme.colors.ink};
    font-family: ${({ theme }) => theme.typography.bodyMd.family};
    font-size: ${({ theme }) => theme.typography.bodyMd.size};
    font-variant-numeric: tabular-nums;
  }

  & input:not([type="checkbox"]):focus,
  & select:focus {
    background-color: ${({ theme }) => theme.colors.field};
  }

  /* The date of birth is one entry in three parts: the strip goes on the row
     that holds them, and the parts sit on it unboxed, so it matches the
     single-value fields beside it rather than reading as three. */
  & [data-date-row] {
    border: 0;
    border-bottom: 2px solid ${({ theme }) => theme.colors.accent};
    border-radius: 0;
    background-color: ${({ theme }) => theme.colors.canvasSoft};
  }

  & [data-date-row]:focus-within {
    background-color: ${({ theme }) => theme.colors.field};
    box-shadow: none;
  }

  & [data-date-row] input {
    min-height: 0;
    padding: 0 ${({ theme }) => theme.spacing.xs};
    background-color: transparent;
    border: 0;
  }

  & legend {
    font-family: ${({ theme }) => theme.typography.control.family};
    font-size: ${({ theme }) => theme.typography.control.size};
    font-weight: ${({ theme }) => theme.typography.control.weight};
    color: ${({ theme }) => theme.colors.body};
  }
`;
const Field = styled.label`
  display: grid;
  gap: ${({ theme }) => theme.spacing.xs};
  font-family: ${({ theme }) => theme.typography.control.family};
  font-size: ${({ theme }) => theme.typography.control.size};
  font-weight: ${({ theme }) => theme.typography.control.weight};
  color: ${({ theme }) => theme.colors.body};
`;
// Same shape as Field, but a div — see its use below.
const FieldGroup = styled.div`
  display: grid;
  gap: ${({ theme }) => theme.spacing.xs};
  font-family: ${({ theme }) => theme.typography.control.family};
  font-size: ${({ theme }) => theme.typography.control.size};
  font-weight: ${({ theme }) => theme.typography.control.weight};
  color: ${({ theme }) => theme.colors.body};
`;
// A yes/no assumption reads box-then-words on one line, level with the
// written fields' baseline, rather than a lone box under its label.
const CheckRow = styled.div`
  display: flex;
  align-items: center;
  gap: ${({ theme }) => theme.spacing.sm};
  min-height: 36px;
  color: ${({ theme }) => theme.colors.ink};
`;
const BoolLabel = styled.label`
  cursor: pointer;
`;
// The label and its "i" sit on one line.
const LabelRow = styled.span`
  display: flex;
  align-items: center;
  gap: ${({ theme }) => theme.spacing.xs};
`;
const Err = styled.p`
  color: ${({ theme }) => theme.colors.negative};
  font-size: 13px;
  margin: 0;
`;

export function AssumptionsPanel({
  assumptions,
}: {
  assumptions: SerializedPlanAssumptions;
}) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const thresholdsId = useId();
  const regimeId = useId();

  // `assumptions` is the committed server value; each field sends the one value
  // it changed, spread over the latest. On success we refresh the route so the
  // chart + verdict re-render; rethrows so the cell reverts on failure.
  const save = async (next: SerializedPlanAssumptions) => {
    setError(null);
    try {
      await updatePlanAssumptions({
        planId: next.id,
        dateOfBirth: next.dateOfBirth,
        retirementAge: next.retirementAge,
        planToAge: next.planToAge,
        inflationPct: next.inflationPct,
        defaultReturnPct: next.defaultReturnPct,
        returnSpreadPct: next.returnSpreadPct,
        taxRegime: next.taxRegime,
        thresholdsInflationLinked: next.thresholdsInflationLinked,
        statePensionAge: next.statePensionAge,
        statePensionAnnual: next.statePensionAnnual,
        expectedDeathAge: next.expectedDeathAge,
      });
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save");
      throw e;
    }
  };

  const a = assumptions;

  return (
    <Panel>
      <Heading>Assumptions</Heading>
      <Grid>
        {/* Three fields rather than a native date input: that renders in the
            browser's locale, so a UK user on a US-locale browser reads
            mm/dd/yyyy, and its calendar is a poor way to reach a birth year.
            An incomplete date arrives as "" and is simply not saved. */}
        <DateField
          birthday
          legend="Date of birth"
          value={a.dateOfBirth}
          onCommit={(iso) => {
            if (!iso) return;
            void save({ ...a, dateOfBirth: iso });
          }}
        />
        <Field>
          Retirement age
          <NumberCell
            value={a.retirementAge}
            min={40}
            max={90}
            onCommit={(v) =>
              save({ ...a, retirementAge: v ?? a.retirementAge })
            }
          />
        </Field>
        <Field>
          Plan to age
          <NumberCell
            value={a.planToAge}
            min={50}
            max={120}
            onCommit={(v) => save({ ...a, planToAge: v ?? a.planToAge })}
          />
        </Field>
        <Field>
          Inflation %
          <NumberCell
            value={a.inflationPct}
            step="0.1"
            min={0}
            max={20}
            onCommit={(v) => save({ ...a, inflationPct: v ?? a.inflationPct })}
          />
        </Field>
        <Field>
          Default return %
          <NumberCell
            value={a.defaultReturnPct}
            step="0.1"
            min={-20}
            max={30}
            onCommit={(v) =>
              save({ ...a, defaultReturnPct: v ?? a.defaultReturnPct })
            }
          />
        </Field>
        <Field>
          Return spread ±%
          <NumberCell
            value={a.returnSpreadPct}
            step="0.1"
            min={0}
            max={10}
            onCommit={(v) =>
              save({ ...a, returnSpreadPct: v ?? a.returnSpreadPct })
            }
          />
        </Field>
        {/* A div for the same reason as the toggle below: the "i" must not
            sit inside a label. A select is its own control, so the label
            points at it by id. */}
        <FieldGroup>
          <LabelRow>
            <BoolLabel htmlFor={regimeId}>Tax regime</BoolLabel>
            <InfoTip
              label="About UK and Scottish tax bands"
              title="Which bands your income is taxed at"
              body="Scotland sets its own income tax rates and bands; England, Wales and Northern Ireland share a different set. Pick whichever applies to where you are resident for tax — it is where you live that decides it, not where you work or who pays you."
            />
          </LabelRow>
          <SelectCell
            id={regimeId}
            value={a.taxRegime}
            options={TAX_REGIMES}
            labels={TAX_REGIME_LABELS}
            onCommit={(v) => save({ ...a, taxRegime: v })}
          />
        </FieldGroup>
        {/* A div, not the usual Field label: the "i" sits beside the label
            text, and a label that wrapped it would claim its clicks for the
            checkbox. The label points at the box by id instead. */}
        <FieldGroup>
          <CheckRow>
            <BoolCell
              id={thresholdsId}
              value={a.thresholdsInflationLinked}
              onCommit={(v) => save({ ...a, thresholdsInflationLinked: v })}
            />
            <BoolLabel htmlFor={thresholdsId}>
              Tax bands rise with inflation
            </BoolLabel>
            <InfoTip
              label="What rises with inflation?"
              title="Tax bands rise with inflation"
              body="The income tax bands themselves — the personal allowance and the points where the higher and additional rates start. Published bands only exist up to the current tax year, so beyond it the projection either lifts them each year with your inflation rate, or leaves them frozen at today's figures. Frozen means more of your income crosses into higher bands every year purely because the numbers grew, which over decades swamps every other assumption in the plan."
            />
          </CheckRow>
        </FieldGroup>
        <Field>
          State pension age
          <NumberCell
            value={a.statePensionAge}
            nullable
            min={50}
            max={80}
            onCommit={(v) => save({ ...a, statePensionAge: v })}
          />
        </Field>
        <Field>
          State pension / yr
          <NumberCell
            value={a.statePensionAnnual}
            nullable
            min={0}
            onCommit={(v) => save({ ...a, statePensionAnnual: v })}
          />
        </Field>
        <Field>
          Expected age at death
          <NumberCell
            value={a.expectedDeathAge}
            nullable
            min={1}
            max={120}
            onCommit={(v) => save({ ...a, expectedDeathAge: v })}
          />
        </Field>
      </Grid>
      {error ? <Err>{error}</Err> : null}
    </Panel>
  );
}
