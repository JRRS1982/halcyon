import { z } from "zod";
import {
  type ReminderContent,
  renderReminderHtml,
  renderReminderText,
} from "./reminderBody";

/**
 * The monthly reminder, as pure functions: when it is due, and what it says.
 *
 * Everything here is deliberately free of Prisma, Resend and `new Date()` —
 * the cron route supplies "now" and the rows, so the two things most likely to
 * be wrong (a date boundary, a sentence) are unit-testable without a network
 * or a clock.
 */

// The four offered send days. Statements close on different days depending on
// the bank, so a single fixed date would reach a lot of people before there was
// anything to import — which teaches them to ignore it. Four choices covers the
// common cycles without turning into a date picker.
export const REMINDER_DAYS = [1, 8, 15, 22] as const;
export type ReminderDay = (typeof REMINDER_DAYS)[number];

export const reminderDaySchema = z.coerce
  .number()
  .refine((n): n is ReminderDay => REMINDER_DAYS.includes(n as ReminderDay), {
    message: "Not an offered reminder day",
  });

export const REMINDER_DAY_LABELS: Record<ReminderDay, string> = {
  1: "1st of the month",
  8: "8th of the month",
  15: "15th of the month",
  22: "22nd of the month",
};

export type ReminderSubscription = {
  userId: string;
  monthlyReminderEnabled: boolean;
  monthlyReminderDay: number;
  monthlyReminderSentAt: Date | null;
  unsubscribeToken: string | null;
  transactionsEnabled: boolean;
};

/**
 * How many days past the chosen one the job will still send.
 *
 * Without this, a send that fails — a Resend blip, a rate limit, a deploy
 * mid-job — costs the user that whole month, because tomorrow is no longer
 * their day. With it, the next daily run picks them back up. Two days is enough
 * to cover a transient outage without the mail turning up so late that it reads
 * as random.
 */
export const REMINDER_RETRY_DAYS = 2;

/**
 * Whether this subscription should be sent to on `now`.
 *
 * The cron fires daily and asks this of every enabled row, so the already-sent
 * check is what makes a second run — a retry, a manual trigger, tomorrow's
 * scheduled run inside the retry window — a no-op. Compared by calendar month
 * rather than by a 30-day window: the promise is "once a month", and a rolling
 * window would drift a day earlier each time until it crossed back into the
 * previous month and sent twice.
 *
 * UTC throughout. The user's timezone would only shift which side of midnight
 * the mail lands on, and a reminder is not time-of-day sensitive; mixing zones
 * here would let the "is it the 8th yet" and "did we already send this month"
 * comparisons disagree at the edges.
 */
export function isReminderDue(
  subscription: ReminderSubscription,
  now: Date,
): boolean {
  if (!subscription.monthlyReminderEnabled) return false;

  const today = now.getUTCDate();
  const chosen = subscription.monthlyReminderDay;
  if (today < chosen || today > chosen + REMINDER_RETRY_DAYS) return false;

  const sentAt = subscription.monthlyReminderSentAt;
  if (!sentAt) return true;

  return (
    sentAt.getUTCFullYear() !== now.getUTCFullYear() ||
    sentAt.getUTCMonth() !== now.getUTCMonth()
  );
}

const monthName = new Intl.DateTimeFormat("en-GB", {
  month: "long",
  timeZone: "UTC",
});

/** The month the reminder is about: the one that just finished. */
export function previousMonthName(now: Date): string {
  // Month -1 of January is December of the year before; Date.UTC rolls it over.
  return monthName.format(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1),
  );
}

// The address the legal pages name. It is in the footer, and it is where a
// reply goes: the sending address is not a mailbox anyone reads.
const CONTACT_EMAIL = "hello@balanced.money";

export type ReminderMessage = {
  subject: string;
  text: string;
  html: string;
  /** The page the footer's "Stop these emails" link opens, for a person. */
  unsubscribeUrl: string;
  /** The RFC 8058 endpoint a mail client POSTs to, for the headers. */
  oneClickUnsubscribeUrl: string;
  replyTo: string;
};

/**
 * The email itself.
 *
 * It carries no figures — not a balance, not a total, not a category. Financial
 * data is not special-category data under UK GDPR Art. 9, so there is no rule
 * against it, but Art. 32 asks for security appropriate to the risk and a
 * mailbox is a poor place for it: it rests on servers we don't control, it gets
 * forwarded, it previews on lock screens, and a mis-send becomes a notifiable
 * breach. Listing only the month's jobs, each a link to its page, keeps the
 * mail provider out of scope as a processor of anything but an email address,
 * and the numbers stay behind a login where they belong.
 *
 * That is also why it takes nothing about the person bar one setting: whether
 * transactions are on picks between two fixed checklists. With no name,
 * account or category passed in, everyone on the same setting gets the same
 * words.
 */
export function buildReminder({
  siteUrl,
  unsubscribeToken,
  now,
  transactionsEnabled,
}: {
  siteUrl: string;
  unsubscribeToken: string;
  now: Date;
  transactionsEnabled: boolean;
}): ReminderMessage {
  const base = siteUrl.replace(/\/$/, "");
  const month = previousMonthName(now);
  const token = encodeURIComponent(unsubscribeToken);
  const unsubscribeUrl = `${base}/unsubscribe?token=${token}`;
  const oneClickUnsubscribeUrl = `${base}/api/unsubscribe?token=${token}`;

  // Every link lands on the work itself: middleware sends a signed-out visitor
  // through /sign-in?next=... and back, and a signed-in one straight there.
  const budget = { label: "Open Budget", url: `${base}/budget` };
  const balances = {
    title: "Update your balances",
    detail: "Use the figure on the last day of the month.",
    link: { label: "Open Balance", url: `${base}/balance` },
  };

  // Which page IS the month's first job depends on the user's mode — the
  // import flow when transactions are on, the budget sheet when they type
  // figures in. For the second kind, entering the month and looking it over
  // are one visit to one sheet, so they get two jobs rather than a third that
  // sends them back where they have just been.
  const { count, jobs, button } = transactionsEnabled
    ? {
        count: "three",
        jobs: [
          {
            title: "Import your statement",
            detail: "Check the suggested categories as you go.",
            link: { label: "Open Transactions", url: `${base}/transactions` },
          },
          balances,
          {
            title: "Look over your budget",
            detail: `See where ${month} differed from your plan.`,
            link: budget,
          },
        ],
        button: {
          label: "Start with your statement",
          url: `${base}/transactions`,
        },
      }
    : {
        count: "two",
        jobs: [
          {
            title: "Enter what you spent",
            detail: `See where ${month} differed from your plan as you go.`,
            link: budget,
          },
          balances,
        ],
        button: { label: "Start with your budget", url: budget.url },
      };

  const content: ReminderContent = {
    sender: "Balanced Money",
    subject: `Your ${month} check-in: ${count} short jobs`,
    preview: "About 15 minutes, and your month is up to date.",
    heading: `Your ${month} check-in`,
    intro: `The month is over, so your statements should be ready. These ${count} jobs bring everything up to date.`,
    jobs,
    button,
    footer: {
      reason:
        "You asked for this monthly reminder in your Balanced Money settings.",
      unsubscribe: { label: "Stop these emails", url: unsubscribeUrl },
      promise: "We never put your figures in an email. Questions?",
      contact: { label: CONTACT_EMAIL, url: `mailto:${CONTACT_EMAIL}` },
    },
  };

  return {
    subject: content.subject,
    text: renderReminderText(content),
    html: renderReminderHtml(content),
    unsubscribeUrl,
    oneClickUnsubscribeUrl,
    replyTo: CONTACT_EMAIL,
  };
}
