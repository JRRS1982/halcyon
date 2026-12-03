"use client";

import type { ReactElement } from "react";
import { createPortal } from "react-dom";
import { ReferenceArea, ReferenceLine } from "recharts";
import type { DefaultTheme } from "styled-components";
import type { Look } from "@/lib/look";
import type { SerializedPlanEvent } from "./serialized";

/*
 * PREVIEW ONLY (src/lib/look.ts): the step 3 chart extras, drawn only when a
 * look is on. With no look every function here returns nothing, so the charts
 * render exactly as #289.
 */

export type LookChartProps = {
  look: Look | null;
  events: readonly SerializedPlanEvent[];
  /** Where the year card renders (looks A and B); null for a tooltip. */
  cardSlot: HTMLElement | null;
};

const BAND_ID = "look-band-gradient";

/** The range band's soft vertical gradient. Render inside the chart. */
export function LookBandGradient({ color }: { color: string }) {
  return (
    <defs>
      <linearGradient id={BAND_ID} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor={color} stopOpacity={0.03} />
        <stop offset="1" stopColor={color} stopOpacity={0.2} />
      </linearGradient>
    </defs>
  );
}

/** The band's fill props: the gradient under a look, else the flat tint. */
export const bandFill = (look: Look | null, color: string) =>
  look
    ? { fill: `url(#${BAND_ID})`, fillOpacity: 1 }
    : { fill: color, fillOpacity: 0.08 };

/** A tooltip's content, moved into the year card when the look has one. */
export const inYearCard = (
  look: Look | null,
  cardSlot: HTMLElement | null,
  content: ReactElement | null,
) =>
  content && look && look !== "c" && cardSlot
    ? createPortal(content, cardSlot)
    : content;

type ViewBox = { x?: number; y?: number; width?: number; height?: number };

const PILL_H = 20;

function Flag({
  viewBox,
  label,
  row,
  look,
  color,
  onColor,
  surface,
}: {
  viewBox?: ViewBox;
  label: string;
  row: number;
  look: Look;
  color: string;
  onColor: string;
  surface: string;
}) {
  const x = viewBox?.x ?? 0;
  const y = (viewBox?.y ?? 0) + 4 + row * (PILL_H + 6);
  const width = label.length * 6.4 + 16;
  if (look === "c") {
    return (
      <text x={x + 5} y={y + 13} fontSize={11} fontWeight={600} fill={color}>
        {label}
      </text>
    );
  }
  const filled = look === "b";
  return (
    <g>
      <rect
        x={x - 1}
        y={y}
        width={width}
        height={PILL_H}
        rx={PILL_H / 2}
        fill={filled ? color : surface}
        stroke={color}
      />
      <text
        x={x + 7}
        y={y + 14}
        fontSize={11.5}
        fontWeight={600}
        fill={filled ? onColor : color}
      >
        {label}
      </text>
    </g>
  );
}

/**
 * The extras as Recharts children (an array, as ageReferenceLines returns, so
 * Recharts recognises each element): shading after the pots run out, a "You
 * are here" line at the plan's first year, and each life event as a flag.
 */
export function lookChartExtras({
  look,
  events,
  minAge,
  maxAge,
  depletionAge,
  theme,
}: {
  look: Look | null;
  events: readonly SerializedPlanEvent[];
  minAge: number;
  maxAge: number;
  depletionAge: number | null;
  theme: DefaultTheme;
}) {
  if (!look) return [];
  const extras: ReactElement[] = [];

  if (depletionAge !== null && depletionAge >= minAge && depletionAge < maxAge)
    extras.push(
      <ReferenceArea
        key="look-depleted"
        x1={depletionAge}
        x2={maxAge}
        fill={theme.colors.negative}
        fillOpacity={0.08}
        strokeOpacity={0}
        ifOverflow="hidden"
      />,
    );

  extras.push(
    <ReferenceLine
      key="look-here"
      x={minAge}
      stroke={theme.colors.accent}
      strokeWidth={2}
      label={({ viewBox }: { viewBox?: ViewBox }) => (
        <Flag
          viewBox={{
            ...viewBox,
            y: (viewBox?.y ?? 0) + (viewBox?.height ?? 0) - 30,
          }}
          label="You are here"
          row={0}
          look={look === "c" ? "c" : "b"}
          color={theme.colors.accent}
          onColor={theme.colors.onPrimary}
          surface={theme.colors.canvas}
        />
      )}
    />,
  );

  events
    .filter((event) => event.age > minAge && event.age <= maxAge)
    .sort((a, b) => a.age - b.age)
    .forEach((event, i) => {
      const color =
        event.direction === "INFLOW"
          ? theme.colors.positive
          : theme.colors.chartProperty;
      extras.push(
        <ReferenceLine
          key={`look-event-${event.id}`}
          x={event.age}
          stroke={color}
          strokeOpacity={0.6}
          strokeWidth={1.2}
          label={({ viewBox }: { viewBox?: ViewBox }) => (
            <Flag
              viewBox={viewBox}
              label={event.label}
              row={1 + (i % 2)}
              look={look}
              color={color}
              onColor={theme.colors.canvas}
              surface={theme.colors.canvas}
            />
          )}
        />,
      );
    });

  return extras;
}
