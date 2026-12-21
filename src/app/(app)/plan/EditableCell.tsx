// src/app/plan/EditableCell.tsx
"use client";

import { useEffect, useState } from "react";
import styled from "styled-components";
import { Checkbox } from "@/components/ui/Checkbox";

// Controlled inline inputs for the plan editors. They commit on blur and:
//  - re-sync to the committed `value` when it changes (after a successful save
//    + revalidate, or any external update) — primitive dep, so an in-flight
//    edit is never clobbered (the committed value only moves once a save lands);
//  - revert (and DON'T save) when a required field is cleared — so clearing a
//    number to retype it never silently persists 0;
//  - commit null when a nullable field is cleared;
//  - revert on a rejected save, so the input reflects the persisted value.

const Input = styled.input`
  width: 100%;
  border: 1px solid ${({ theme }) => theme.colors.fieldBorder};
  border-radius: ${({ theme }) => theme.rounded.sm};
  padding: ${({ theme }) => theme.spacing.xs};
  font-size: 13px;
`;

const Select = styled.select`
  width: 100%;
  border: 1px solid ${({ theme }) => theme.colors.fieldBorder};
  border-radius: ${({ theme }) => theme.rounded.sm};
  padding: ${({ theme }) => theme.spacing.xs};
  font-size: 13px;
`;

const fmtNum = (v: number | null): string => (v === null ? "" : String(v));

export function NumberCell({
  value,
  nullable = false,
  step,
  min,
  max,
  placeholder,
  onCommit,
}: {
  value: number | null;
  nullable?: boolean;
  step?: string;
  min?: number;
  max?: number;
  placeholder?: string;
  onCommit: (value: number | null) => Promise<void> | void;
}) {
  const [buf, setBuf] = useState<string>(fmtNum(value));
  useEffect(() => {
    setBuf(fmtNum(value));
  }, [value]);

  const commit = async () => {
    const trimmed = buf.trim();
    if (trimmed === "") {
      if (nullable) {
        if (value === null) return;
        await onCommit(null);
        return;
      }
      setBuf(fmtNum(value)); // required field cleared → revert, never save 0
      return;
    }
    const n = Number(trimmed);
    if (Number.isNaN(n)) {
      setBuf(fmtNum(value));
      return;
    }
    // Clamp to the field's bounds so an out-of-range value snaps to the limit
    // inline rather than failing the server validation and reverting.
    const clamped = Math.min(
      Math.max(n, min ?? Number.NEGATIVE_INFINITY),
      max ?? Number.POSITIVE_INFINITY,
    );
    if (clamped === value) {
      setBuf(fmtNum(value));
      return;
    }
    try {
      await onCommit(clamped);
      if (clamped !== n) setBuf(fmtNum(clamped)); // reflect the clamp immediately
    } catch {
      setBuf(fmtNum(value));
    }
  };

  return (
    <Input
      type="number"
      step={step}
      min={min}
      max={max}
      placeholder={placeholder}
      value={buf}
      onChange={(e) => setBuf(e.target.value)}
      onBlur={commit}
    />
  );
}

export function SelectCell<T extends string>({
  id,
  describedBy,
  value,
  options,
  labels,
  onCommit,
}: {
  // As BoolCell: set when the label is a sibling rather than a wrapper.
  id?: string;
  /** The id of a note that explains the choice, read out with the field. */
  describedBy?: string;
  value: T;
  options: readonly T[];
  labels?: Partial<Record<T, string>>;
  onCommit: (value: T) => Promise<void> | void;
}) {
  const [buf, setBuf] = useState<T>(value);
  useEffect(() => {
    setBuf(value);
  }, [value]);

  const change = async (next: T) => {
    if (next === value) return;
    setBuf(next); // optimistic
    try {
      await onCommit(next);
    } catch {
      setBuf(value);
    }
  };

  return (
    <Select
      id={id}
      aria-describedby={describedBy}
      value={buf}
      onChange={(e) => change(e.target.value as T)}
    >
      {options.map((o) => (
        <option key={o} value={o}>
          {labels?.[o] ?? o}
        </option>
      ))}
    </Select>
  );
}

export function TextCell<N extends boolean = false>({
  value,
  type = "text",
  placeholder,
  nullable,
  onCommit,
}: {
  value: string;
  type?: "text" | "date";
  placeholder?: string;
  // Mirrors NumberCell: opt-in, defaults false so every existing (required)
  // caller keeps reverting on blank untouched. A date field is the only
  // caller that sets this — an account's name, e.g., must never go blank.
  nullable?: N;
  onCommit: (
    value: N extends true ? string | null : string,
  ) => Promise<void> | void;
}) {
  const [buf, setBuf] = useState<string>(value);
  useEffect(() => {
    setBuf(value);
  }, [value]);

  const commit = async () => {
    if (buf.trim() === "") {
      if (nullable) {
        if (value === "") return; // already blank — nothing to commit
        await (onCommit as (value: string | null) => Promise<void> | void)(
          null,
        );
        return;
      }
      setBuf(value); // required → revert, never save blank
      return;
    }
    if (buf === value) return;
    try {
      await (onCommit as (value: string) => Promise<void> | void)(buf);
    } catch {
      setBuf(value);
    }
  };

  return (
    <Input
      type={type}
      placeholder={placeholder}
      value={buf}
      onChange={(e) => setBuf(e.target.value)}
      onBlur={commit}
    />
  );
}

export function BoolCell({
  id,
  value,
  onCommit,
}: {
  // Set when the label is a sibling rather than a wrapper — a label that also
  // wraps other controls would claim their clicks.
  id?: string;
  value: boolean;
  onCommit: (value: boolean) => Promise<void> | void;
}) {
  // Fully controlled by `value`: on a successful save the committed prop
  // re-renders the box; on a rejected save the row's `setError` re-render
  // restores the old `value`, reverting it. We catch here so the rejected
  // save (which the row rethrows so cells can revert) isn't an unhandled
  // promise rejection — the row already surfaces the error message.
  const handle = async (checked: boolean) => {
    try {
      await onCommit(checked);
    } catch {
      // row shows the error; controlled `value` reverts on the next render
    }
  };
  return (
    <Checkbox
      id={id}
      checked={value}
      onChange={(e) => handle(e.target.checked)}
    />
  );
}
