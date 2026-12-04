// src/app/plan/ChartPanel.tsx
"use client";

import nextDynamic from "next/dynamic";
import { useState } from "react";
import styled from "styled-components";
import { ChartFallback } from "@/components/ui/ChartFallback";
import type { YearProjection } from "@/lib/plan";
import type { NumberFormat } from "@/lib/settings/currency";
import { PlanCard } from "./PlanCard";
import type { SerializedPlanEvent } from "./serialized";
import { ViewSwitch } from "./ViewSwitch";

// Only one of the three views is ever on screen, but all three used to be in
// the page's bundle. Loading each on demand means the user pays for the tab
// they actually open — and none of recharts arrives until this panel renders.
//
// The options object is written out at each call site rather than shared:
// Turbopack statically analyses `dynamic()` and needs the literal inline.
const NetWorthChart = nextDynamic(
  () => import("./NetWorthChart").then((m) => m.NetWorthChart),
  { ssr: false, loading: () => <ChartFallback height={320} /> },
);
const CashFlowChart = nextDynamic(
  () => import("./CashFlowChart").then((m) => m.CashFlowChart),
  { ssr: false, loading: () => <ChartFallback height={320} /> },
);
const LiquidAssetsChart = nextDynamic(
  () => import("./LiquidAssetsChart").then((m) => m.LiquidAssetsChart),
  { ssr: false, loading: () => <ChartFallback height={320} /> },
);

type View = "networth" | "cashflow" | "liquid";

const VIEWS: { id: View; label: string }[] = [
  { id: "networth", label: "Net worth" },
  { id: "cashflow", label: "Cash flow" },
  { id: "liquid", label: "Liquid assets" },
];

// One-line explainer shown under the switcher — the net-worth vs liquid-assets
// distinction (all wealth incl. property vs only the drawdownable pots) isn't
// obvious from the chart alone.
const DESCRIPTIONS: Record<View, string> = {
  networth:
    "Everything you own minus what you owe — all assets, including property, with debts subtracted. Your total financial position in today's money.",
  cashflow:
    "Money in vs money out each year: income and pot withdrawals above the line; spending, tax, loan repayments and saving below. While you're working, a surplus (positive cash flow) is saved into your pots. In retirement the plan draws that money back out of your accounts to cover spending, so net cash flow sits around zero for as long as your assets last. Red marks years where the money falls short.",
  liquid:
    "Only the pots you can draw on — pensions, ISAs, GIAs and cash. Property and defined-benefit pensions are excluded. Shows whether your spendable savings last.",
};

const Caption = styled.p`
  margin: 0;
  font-size: 13px;
  line-height: 1.5;
  color: ${({ theme }) => theme.colors.body};
`;

// On a phone the 140px label gutter (PLOT_LEFT_INSET) leaves almost no plot
// width, so the chart keeps a working width and pans inside the card — the
// same treatment the timeline and the sheets give wide content. 480px matches
// the timeline's Plot floor so the two panels pan over the same span.
const ChartScroller = styled.div`
  overflow-x: auto;
  -webkit-overflow-scrolling: touch;
`;
const ChartArea = styled.div`
  min-width: 480px;
`;

// The chart's tooltip, set flat under the plot as one wrapping line of figures.
const YearCard = styled.div`
  &:empty {
    display: none;
  }

  & > div {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 4px 22px;
    min-width: 0;
    padding: 10px 14px;
    font-size: 13px;
    background: ${({ theme }) => theme.colors.canvasSoft};
    border: 1px solid ${({ theme }) => theme.colors.panelBorder};
    border-radius: 10px;
    box-shadow: none;
  }

  & > div > * {
    margin: 0;
    padding: 0;
    border: 0;
    gap: 8px;
  }
`;

export function ChartPanel({
  low,
  mid,
  high,
  currency,
  numberFormat,
  retirementAge,
  statePensionAge,
  expectedDeathAge,
  events,
}: {
  low: YearProjection[];
  mid: YearProjection[];
  high: YearProjection[];
  currency: string;
  numberFormat: NumberFormat;
  retirementAge: number;
  statePensionAge: number | null;
  expectedDeathAge: number | null;
  events: readonly SerializedPlanEvent[];
}) {
  const [view, setView] = useState<View>("networth");
  // The readout for the year under the pointer renders here, under the chart,
  // rather than as a tooltip over the lines it describes.
  const [cardSlot, setCardSlot] = useState<HTMLElement | null>(null);
  const extrasProps = { events, cardSlot };

  return (
    <PlanCard>
      <ViewSwitch
        label="Chart view"
        options={VIEWS}
        value={view}
        onChange={setView}
      />
      <Caption>{DESCRIPTIONS[view]}</Caption>
      <div>
        <ChartScroller data-chart-scroller>
          <ChartArea>
            {view === "networth" && (
              <NetWorthChart
                {...extrasProps}
                low={low}
                mid={mid}
                high={high}
                currency={currency}
                numberFormat={numberFormat}
                retirementAge={retirementAge}
                statePensionAge={statePensionAge}
                expectedDeathAge={expectedDeathAge}
              />
            )}
            {view === "cashflow" && (
              <CashFlowChart
                {...extrasProps}
                years={mid}
                currency={currency}
                numberFormat={numberFormat}
                retirementAge={retirementAge}
                statePensionAge={statePensionAge}
                expectedDeathAge={expectedDeathAge}
              />
            )}
            {view === "liquid" && (
              <LiquidAssetsChart
                {...extrasProps}
                low={low}
                mid={mid}
                high={high}
                currency={currency}
                numberFormat={numberFormat}
                retirementAge={retirementAge}
                statePensionAge={statePensionAge}
                expectedDeathAge={expectedDeathAge}
              />
            )}
          </ChartArea>
        </ChartScroller>
        <YearCard ref={setCardSlot} />
      </div>
    </PlanCard>
  );
}
