import { z } from "zod";

// Date helpers for FinancialPeriod. v1 uses UTC calendar months only.

export const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

export type PeriodRange = {
  startDate: Date;
  endDate: Date;
  label: string;
};

// Bounds for anything that reaches monthRangeFor or a FinancialPeriod write.
//
// Unbounded, `[2026, 999]` yields MONTH_NAMES[999] === undefined (a row labelled
// "undefined 2026") and a startDate centuries out, and a loop over distinct
// years mints junk periods without limit. 1900–2200 is wider than any ledger a
// person will keep and still three orders of magnitude tighter than the integer
// space. Month is 0-indexed, so 0–11.
export const calendarYear = z.number().int().min(1900).max(2200);
export const calendarMonth = z.number().int().min(0).max(11);

// A plain calendar date typed into a form, as YYYY-MM-DD.
//
// The shape alone is not enough, and the two ways it falls short fail
// differently. An out-of-range month — "2026-13-01" — makes new Date() return
// Invalid Date, which reaches Prisma and throws; the user sees a 500 for what
// is really a validation error. An impossible day is quieter and worse:
// new Date("2026-02-30") does not fail, it rolls forward to 2 March, so the
// row is stored under a date nobody typed and nothing ever says so.
//
// Round-tripping through Date.UTC is what separates the two from a real date:
// a rolled-over date no longer matches the numbers it was built from.
export const calendarDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Enter a date as YYYY-MM-DD")
  .refine((value) => {
    const [year, month, day] = value.split("-").map(Number);
    if (year === undefined || month === undefined || day === undefined) {
      return false;
    }
    if (calendarYear.safeParse(year).error) return false;

    const parsed = new Date(Date.UTC(year, month - 1, day));
    return (
      parsed.getUTCFullYear() === year &&
      parsed.getUTCMonth() === month - 1 &&
      parsed.getUTCDate() === day
    );
  }, "Enter a real calendar date");

// Returns the calendar-month range for a given (year, month) — month is
// 0-indexed (0=Jan, 11=Dec). startDate is the first of the month at 00:00 UTC;
// endDate is the last day of the month at 00:00 UTC. Label is "<Month> <Year>".
export function monthRangeFor(year: number, month: number): PeriodRange {
  const startDate = new Date(Date.UTC(year, month, 1));
  const endDate = new Date(Date.UTC(year, month + 1, 0));
  const label = `${MONTH_NAMES[month]} ${year}`;
  return { startDate, endDate, label };
}

// Returns the calendar-month range containing `now`, in UTC.
export function currentMonthRange(now: Date = new Date()): PeriodRange {
  return monthRangeFor(now.getUTCFullYear(), now.getUTCMonth());
}

// Returns the (year, month) immediately before `date` (UTC), handling year
// rollover. Month is 0-indexed.
export function previousMonth(date: Date): { year: number; month: number } {
  const d = new Date(date);
  d.setUTCMonth(d.getUTCMonth() - 1);
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() };
}

// Returns the (year, month) immediately after `date` (UTC), handling year
// rollover. Month is 0-indexed.
export function nextMonth(date: Date): { year: number; month: number } {
  const d = new Date(date);
  d.setUTCMonth(d.getUTCMonth() + 1);
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() };
}

// Short month labels (3-letter) for picker UI.
export const MONTH_LABELS_SHORT = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

// Format (year, month-0-indexed) → "YYYY-MM" for the ?ym= URL param.
export function formatYm(year: number, month: number): string {
  const m = String(month + 1).padStart(2, "0");
  return `${year}-${m}`;
}

// Parse "YYYY-MM" → { year, month-0-indexed } or null if malformed.
export function parseYm(s: string): { year: number; month: number } | null {
  const match = /^(\d{4})-(\d{2})$/.exec(s);
  if (!match) return null;
  const year = Number(match[1]);
  const m = Number(match[2]);
  // The same bounds parseDate and the copy schemas use. Unbounded, /budget?ym=
  // accepted any four-digit year, and that page's render creates a period —
  // so the URL set how many a single user could mint.
  if (calendarYear.safeParse(year).error || m < 1 || m > 12) return null;
  return { year, month: m - 1 };
}
