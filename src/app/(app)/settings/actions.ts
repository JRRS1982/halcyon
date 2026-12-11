"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUserId } from "@/lib/auth/requireUserId";
import { isDashboardChartKey } from "@/lib/dashboard/charts";
import { reminderDaySchema } from "@/lib/email/reminder";
import { ensureUnsubscribeToken } from "@/lib/email/subscriptions";
import { prisma } from "@/lib/prisma";
import { CURRENCY_CODES, NUMBER_FORMATS } from "@/lib/settings/currency";
import { DATE_FORMATS } from "@/lib/settings/dateFormat";
import { isThemePreference } from "@/lib/settings/theme";

const updateSettingsSchema = z.object({
  currency: z.enum(CURRENCY_CODES),
  numberFormat: z.enum(NUMBER_FORMATS),
  dateFormat: z.enum(DATE_FORMATS),
});

// Saves the Format preferences (currency, number format, date format).
// The transactions toggle is handled separately (toggleTransactions).
export async function updateSettings(formData: FormData) {
  const userId = await requireUserId("/settings");
  const parsed = updateSettingsSchema.parse({
    currency: formData.get("currency"),
    numberFormat: formData.get("numberFormat"),
    dateFormat: formData.get("dateFormat"),
  });

  await prisma.userSettings.upsert({
    where: { userId },
    update: parsed,
    create: { userId, ...parsed },
  });

  // Read by /budget and /balance server components for formatting, and the
  // date format by the app layout, which provides it to every page's dates.
  revalidatePath("/", "layout");
}

const setChartVisibilitySchema = z.object({
  key: z.string(),
  visible: z.boolean(),
});

// Shows/hides a single dashboard chart group for the user by adding/removing
// its key from UserSettings.hiddenCharts.
export async function setChartVisibility(
  input: z.input<typeof setChartVisibilitySchema>,
) {
  const userId = await requireUserId("/settings");
  const { key, visible } = setChartVisibilitySchema.parse(input);
  if (!isDashboardChartKey(key)) throw new Error("Unknown chart");

  const row = await prisma.userSettings.upsert({
    where: { userId },
    update: {},
    create: { userId },
    select: { hiddenCharts: true },
  });
  const hidden = new Set(row.hiddenCharts);
  if (visible) hidden.delete(key);
  else hidden.add(key);

  await prisma.userSettings.update({
    where: { userId },
    data: { hiddenCharts: Array.from(hidden) },
  });
  revalidatePath("/dashboard");
  revalidatePath("/settings");
}

// Flips the transactions feature on/off. Called from the toggle's own confirm
// dialog (not the Save button). Changes the nav + route gating + budget
// actuals, all rendered server-side, so revalidate the whole layout.
export async function toggleTransactions(enabled: boolean) {
  const userId = await requireUserId("/settings");
  await prisma.userSettings.upsert({
    where: { userId },
    update: { transactionsEnabled: enabled },
    create: { userId, transactionsEnabled: enabled },
  });
  revalidatePath("/", "layout");
}

// Shows or hides Plan. Nothing is deleted: switched back on, the plan is as it
// was. The nav link lives in the layout, so the whole layout revalidates.
export async function togglePlan(enabled: boolean) {
  const userId = await requireUserId("/settings");
  await prisma.userSettings.upsert({
    where: { userId },
    update: { planEnabled: enabled },
    create: { userId, planEnabled: enabled },
  });
  revalidatePath("/", "layout");
}

// Flips the budget Transfers section on/off. Only affects the budget page's
// rendering and the ledger's Transfer option, so revalidate those.
export async function toggleTransfers(enabled: boolean) {
  const userId = await requireUserId("/settings");
  await prisma.userSettings.upsert({
    where: { userId },
    update: { transfersEnabled: enabled },
    create: { userId, transfersEnabled: enabled },
  });
  revalidatePath("/budget");
  revalidatePath("/transactions");
  revalidatePath("/settings");
}

// AI category suggestions (ADR-005). Turning it on is the user's consent to
// merchant names going to Anthropic, so it is only ever set from here, by the
// user. Off stops new calls; suggestions already on rows stay as suggestions.
export async function toggleAiCategorySuggestions(enabled: boolean) {
  const userId = await requireUserId("/settings");
  await prisma.userSettings.upsert({
    where: { userId },
    update: { aiCategorySuggestionsEnabled: enabled },
    create: { userId, aiCategorySuggestionsEnabled: enabled },
  });
  revalidatePath("/transactions");
  revalidatePath("/settings");
}

// The colour scheme lives on <html>, which the root layout renders — so the
// whole layout has to revalidate, not just /settings, or the page would save
// the choice and keep showing the old scheme until a hard refresh.
export async function setThemePreference(preference: string) {
  const userId = await requireUserId("/settings");
  if (!isThemePreference(preference)) return;

  await prisma.userSettings.upsert({
    where: { userId },
    update: { themePreference: preference },
    create: { userId, themePreference: preference },
  });
  revalidatePath("/", "layout");
}

// Turns the monthly reminder on or off.
//
// Enabling mints the unsubscribe token in the same breath, so the token always
// exists before any email could carry a link to it — the cron skips a
// subscription with no token rather than sending mail nobody can escape.
export async function toggleMonthlyReminder(enabled: boolean) {
  const userId = await requireUserId("/settings");

  await prisma.userSettings.upsert({
    where: { userId },
    update: { monthlyReminderEnabled: enabled },
    create: { userId, monthlyReminderEnabled: enabled },
  });
  if (enabled) await ensureUnsubscribeToken(userId);

  revalidatePath("/settings");
}

// Which day of the month the reminder goes out on.
export async function setMonthlyReminderDay(day: number) {
  const userId = await requireUserId("/settings");
  const parsed = reminderDaySchema.safeParse(day);
  if (!parsed.success) return;

  await prisma.userSettings.upsert({
    where: { userId },
    update: { monthlyReminderDay: parsed.data },
    create: { userId, monthlyReminderDay: parsed.data },
  });
  revalidatePath("/settings");
}
