"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  MONTH_LABELS_SHORT,
  nextMonth,
  previousMonth,
} from "@/lib/budget/period";
import {
  PeriodLabel,
  PickerGrid,
  PickerHeader,
  PickerMonth,
  PickerPopover,
  PickerYearButton,
  PickerYearLabel,
  StepArrow,
  StepperWrapper,
  TodayButton,
} from "./MonthStepper.styled";
import { pickerLeft } from "./pickerLeft";

type MonthStepperProps = {
  year: number;
  /** 0-based, as `Date.getUTCMonth()` returns it. */
  month: number;
  label: string;
  onNavigate: (year: number, month: number) => void;
};

/**
 * The toolbar's month control: [Today] [◀] [Month ▾] [▶], with a month-and-
 * year picker under the label. Today sits apart so the arrows flank the month
 * they step. The picker is a group, not a dialog: opening it does not move or
 * trap focus.
 */
export function MonthStepper({
  year,
  month,
  label,
  onNavigate,
}: MonthStepperProps) {
  // What Today targets, in UTC like the period itself.
  const today = useMemo(() => {
    const d = new Date();
    return { year: d.getUTCFullYear(), month: d.getUTCMonth() };
  }, []);
  const isOnCurrentMonth = year === today.year && month === today.month;

  const [isPickerOpen, setIsPickerOpen] = useState(false);
  const [pickerYear, setPickerYear] = useState(year);
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const labelRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  // Set before paint, so the popover never shows anywhere but under its label.
  useLayoutEffect(() => {
    const stepper = wrapperRef.current;
    const label = labelRef.current;
    const popover = popoverRef.current;
    if (!isPickerOpen || !stepper || !label || !popover) return;
    const left = pickerLeft({
      stepperLeft: stepper.getBoundingClientRect().left,
      labelLeft: label.getBoundingClientRect().left,
      popoverWidth: popover.offsetWidth,
      viewportWidth: document.documentElement.clientWidth,
    });
    popover.style.left = `${left}px`;
  }, [isPickerOpen]);

  useEffect(() => {
    if (!isPickerOpen) return;
    const onMouseDown = (e: MouseEvent) => {
      if (e.target instanceof Node && wrapperRef.current?.contains(e.target))
        return;
      setIsPickerOpen(false);
    };
    document.addEventListener("mousedown", onMouseDown);
    return () => document.removeEventListener("mousedown", onMouseDown);
  }, [isPickerOpen]);

  const navigate = (targetYear: number, targetMonth: number) => {
    setIsPickerOpen(false);
    onNavigate(targetYear, targetMonth);
  };
  const step = (move: typeof previousMonth) => {
    const target = move(new Date(Date.UTC(year, month, 1)));
    navigate(target.year, target.month);
  };

  return (
    <StepperWrapper ref={wrapperRef}>
      <TodayButton
        onClick={() => navigate(today.year, today.month)}
        disabled={isOnCurrentMonth}
      >
        Today
      </TodayButton>
      <StepArrow
        onClick={() => step(previousMonth)}
        aria-label="Previous month"
      >
        ◀
      </StepArrow>
      <PeriodLabel
        ref={labelRef}
        onClick={() => {
          setPickerYear(year);
          setIsPickerOpen((open) => !open);
        }}
        aria-expanded={isPickerOpen}
      >
        {label} ▾
      </PeriodLabel>
      <StepArrow onClick={() => step(nextMonth)} aria-label="Next month">
        ▶
      </StepArrow>
      {isPickerOpen && (
        <PickerPopover ref={popoverRef} role="group" aria-label="Pick period">
          <PickerHeader>
            <PickerYearButton
              onClick={() => setPickerYear((y) => y - 1)}
              aria-label="Previous year"
            >
              ◀
            </PickerYearButton>
            <PickerYearLabel>{pickerYear}</PickerYearLabel>
            <PickerYearButton
              onClick={() => setPickerYear((y) => y + 1)}
              aria-label="Next year"
            >
              ▶
            </PickerYearButton>
          </PickerHeader>
          <PickerGrid>
            {MONTH_LABELS_SHORT.map((short, i) => (
              <PickerMonth
                key={short}
                $current={pickerYear === year && i === month}
                onClick={() => navigate(pickerYear, i)}
              >
                {short}
              </PickerMonth>
            ))}
          </PickerGrid>
        </PickerPopover>
      )}
    </StepperWrapper>
  );
}
