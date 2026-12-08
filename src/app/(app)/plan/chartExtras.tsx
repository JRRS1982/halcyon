"use client";

import type { ReactElement } from "react";
import { createPortal } from "react-dom";
import { ReferenceArea, ReferenceLine } from "recharts";
import type { DefaultTheme } from "styled-components";
import type { SerializedPlanEvent } from "./serialized";

// The marks every plan chart shares beyond its own series: where the user is
// now, their life events, the years after the pots run dry, the range band's
// gradient, and the year card the readout moves into.

export type ChartExtrasProps = {
  events: readonly SerializedPlanEvent[];
  /** Where the year card renders; until it mounts, the readout stays a tooltip. */
  cardSlot: HTMLElement | null;
};

const BAND_ID = "plan-band-gradient";

/** The range band's soft vertical gradient. Render inside the chart. */
export function BandGradient({ color }: { color: string }) {
  return (
    <defs>
      <linearGradient id={BAND_ID} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor={color} stopOpacity={0.03} />
        <stop offset="1" stopColor={color} stopOpacity={0.2} />
      </linearGradient>
    </defs>
  );
}

/** The range band's fill props. */
export const bandFill = { fill: `url(#${BAND_ID})`, fillOpacity: 1 };

/** A tooltip's content, moved into the year card under the chart. */
export const inYearCard = (
  cardSlot: HTMLElement | null,
  content: ReactElement | null,
) => (content && cardSlot ? createPortal(content, cardSlot) : content);

type ViewBox = { x?: number; y?: number; width?: number; height?: number };

const PILL_H = 20;

/**
 * A small pill hung off a reference line: filled for "you are here", outlined
 * for an event. The colour marks the pill; the label is set in a text colour,
 * since a chart hue only has to clear 3:1 and the label is small text.
 */
function Flag({
  viewBox,
  label,
  row,
  isFilled,
  color,
  textColor,
  surface,
}: {
  viewBox?: ViewBox;
  label: string;
  row: number;
  isFilled: boolean;
  color: string;
  textColor: string;
  surface: string;
}) {
  const x = viewBox?.x ?? 0;
  const y = (viewBox?.y ?? 0) + 4 + row * (PILL_H + 6);
  const width = label.length * 6.4 + 16;
  return (
    <g>
      <rect
        x={x - 1}
        y={y}
        width={width}
        height={PILL_H}
        rx={PILL_H / 2}
        fill={isFilled ? color : surface}
        stroke={color}
      />
      <text
        x={x + 7}
        y={y + 14}
        fontSize={11.5}
        fontWeight={600}
        fill={textColor}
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
export function chartExtras({
  events,
  minAge,
  maxAge,
  depletionAge,
  theme,
}: {
  events: readonly SerializedPlanEvent[];
  minAge: number;
  maxAge: number;
  depletionAge: number | null;
  theme: DefaultTheme;
}) {
  const extras: ReactElement[] = [];

  if (depletionAge !== null && depletionAge >= minAge && depletionAge < maxAge)
    extras.push(
      <ReferenceArea
        key="extra-depleted"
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
      key="extra-here"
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
          isFilled
          color={theme.colors.accent}
          textColor={theme.colors.onPrimary}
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
          key={`extra-event-${event.id}`}
          x={event.age}
          stroke={color}
          strokeOpacity={0.6}
          strokeWidth={1.2}
          label={({ viewBox }: { viewBox?: ViewBox }) => (
            <Flag
              viewBox={viewBox}
              label={event.label}
              row={1 + (i % 2)}
              isFilled={false}
              color={color}
              textColor={theme.colors.body}
              surface={theme.colors.canvas}
            />
          )}
        />,
      );
    });

  return extras;
}
