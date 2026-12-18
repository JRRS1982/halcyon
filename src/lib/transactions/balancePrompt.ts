import type { AccountKind } from "@prisma/client";
import { MONTH_NAMES, monthRangeFor } from "@/lib/budget/period";
import { money14 } from "@/lib/money/bounds";
import {
  DEFAULT_NUMBER_FORMAT,
  formatAmount,
  groupForEditing,
  NUMBER_FORMAT_SPEC,
  type NumberFormat,
  parseEditable,
  symbolFor,
} from "@/lib/settings/currency";

// The step after a statement import: it asks for the account's balance in the
// month the statement ran to, so importing and updating Balance happen in one
// go. Balance holds one value per account per month and no day, so the step
// names a month and only advises on the day.

/** What the step asks about, worked out by the import that just ran. */
export type BalancePrompt = {
  accountId: string;
  kind: AccountKind;
  year: number;
  /** 0-indexed, as monthRangeFor takes it. */
  month: number;
  /** What Balance already holds for that month, if anything. */
  existing: { value: number; isCarriedOver: boolean } | null;
};

/** The calendar month (UTC) of the newest date, or null when there is none. */
export function newestMonth(
  dates: readonly Date[],
): { year: number; month: number } | null {
  if (dates.length === 0) return null;
  const newest = new Date(Math.max(...dates.map((date) => date.getTime())));
  return { year: newest.getUTCFullYear(), month: newest.getUTCMonth() };
}

export type BalanceStepCopy = {
  title: string;
  label: string;
  /** Which day's figure to use. */
  hint: string;
  /** What the month already holds, so it is replaced knowingly. */
  existing: string | null;
  /** Said once the value is saved. */
  saved: string;
};

const WORDS = {
  ASSET: {
    label: "Balance",
    onTheDay: "the balance",
    today: "Today's balance",
  },
  LIABILITY: {
    label: "Amount owed",
    onTheDay: "what you owed",
    today: "What you owe today",
  },
} satisfies Record<AccountKind, Record<string, string>>;

const COMPARABLE = "last day of every month keeps your months comparable.";

/**
 * Every sentence the step shows. `today` decides the hint: a month that has
 * reached its last day asks for that day's figure, an unfinished one takes
 * today's for now.
 */
export function balanceStepCopy({
  prompt,
  accountName,
  today,
  currency,
  numberFormat = DEFAULT_NUMBER_FORMAT,
}: {
  prompt: BalancePrompt;
  accountName: string;
  today: Date;
  currency: string;
  numberFormat?: NumberFormat;
}): BalanceStepCopy {
  const { endDate, label: monthLabel } = monthRangeFor(
    prompt.year,
    prompt.month,
  );
  const words = WORDS[prompt.kind];
  const lastDay = `${endDate.getUTCDate()} ${MONTH_NAMES[prompt.month]}`;
  const todayUtc = Date.UTC(
    today.getUTCFullYear(),
    today.getUTCMonth(),
    today.getUTCDate(),
  );
  const hasReachedLastDay = todayUtc >= endDate.getTime();
  const held = prompt.existing
    ? formatAmount(currency, prompt.existing.value, numberFormat)
    : "";

  return {
    title:
      prompt.kind === "LIABILITY"
        ? `Update what you owe on ${accountName} for ${monthLabel}`
        : `Update the ${monthLabel} balance for ${accountName}`,
    label: words.label,
    hint: hasReachedLastDay
      ? `Use ${words.onTheDay} on ${lastDay}. The ${COMPARABLE}`
      : `${words.today} is fine for now. Update it on ${lastDay}: the ${COMPARABLE}`,
    existing: !prompt.existing
      ? null
      : prompt.existing.isCarriedOver
        ? `${held} was copied from an earlier month and is not confirmed for ${monthLabel}. Save to confirm it, or type the new figure.`
        : `${monthLabel} already has ${held} recorded. Saving replaces it.`,
    saved: `${monthLabel} balance saved for ${accountName}.`,
  };
}

/**
 * A stored value as the field shows it for editing: grouped the user's way,
 * with pence only when there are some, so it reads back to the same number.
 */
export function editableBalance(
  value: number,
  numberFormat: NumberFormat = DEFAULT_NUMBER_FORMAT,
): string {
  const pence = Math.round(Math.abs(value) * 100);
  const whole = Math.trunc(pence / 100);
  const rest = pence % 100;
  const { decimal } = NUMBER_FORMAT_SPEC[numberFormat];
  const digits =
    rest === 0
      ? String(whole)
      : `${whole}${decimal}${String(rest).padStart(2, "0")}`;
  return `${value < 0 ? "-" : ""}${groupForEditing(digits, numberFormat)}`;
}

const escapeForRegExp = (text: string) =>
  text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// A whole amount and nothing else: digits, grouped in threes or not at all,
// then at most two decimals. parseEditable reads the number, but it reads the
// front of anything ("12 or so" is 12), so the shape is checked first.
const amountShape = (numberFormat: NumberFormat): RegExp => {
  const { thousands, decimal } = NUMBER_FORMAT_SPEC[numberFormat];
  return new RegExp(
    `^(?:\\d{1,3}(?:${escapeForRegExp(thousands)}\\d{3})+|\\d+)(?:${escapeForRegExp(decimal)}\\d{1,2})?$`,
  );
};

export type TypedBalance =
  | { ok: true; value: number }
  | { ok: false; reason: string };

/**
 * Reads what was typed in the step's field: "1,250" and "£1,250.00" are
 * amounts, in the user's own number format and currency. Anything it cannot
 * read whole is refused with a reason, never saved in part.
 */
export function readBalance(
  typed: string,
  kind: AccountKind,
  currency: string,
  numberFormat: NumberFormat = DEFAULT_NUMBER_FORMAT,
): TypedBalance {
  const text = typed.trim();
  if (text === "") {
    return {
      ok: false,
      reason:
        kind === "LIABILITY"
          ? "Enter what you owe, or choose Not now."
          : "Enter the balance, or choose Not now.",
    };
  }

  const isNegative = /^[-−]/.test(text);
  const unsigned = isNegative ? text.slice(1).trimStart() : text;
  const symbol = symbolFor(currency);
  const digits =
    symbol !== "" && unsigned.startsWith(symbol)
      ? unsigned.slice(symbol.length).trimStart()
      : unsigned;

  if (!amountShape(numberFormat).test(digits)) {
    return {
      ok: false,
      reason: `That is not a clear amount. Type it like ${editableBalance(1250.5, numberFormat)}.`,
    };
  }

  const value = parseEditable(digits, numberFormat) * (isNegative ? -1 : 1);
  if (money14.safeParse(value).error) {
    return { ok: false, reason: "That number is too large to save." };
  }
  return { ok: true, value };
}
