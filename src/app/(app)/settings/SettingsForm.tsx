"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import styled from "styled-components";
import { Button } from "@/components/ui/Button";
import { PageHeader } from "@/components/ui/PageHeader";
import { Switch } from "@/components/ui/Switch";
import {
  REMINDER_DAY_LABELS,
  REMINDER_DAYS,
  type ReminderDay,
} from "@/lib/email/reminder";
import { boxedField } from "@/lib/field";
import { appear } from "@/lib/motion";
import {
  THEME_PREFERENCE_LABELS,
  THEME_PREFERENCES,
  type ThemePreference,
} from "@/lib/settings/theme";
import {
  setMonthlyReminderDay,
  setThemePreference,
  toggleAiCategorySuggestions,
  toggleMonthlyReminder,
  togglePlan,
  toggleTransactions,
  toggleTransfers,
} from "./actions";
import { SectionHeading, SettingsCard } from "./SectionHeading";

// A section, not the page's <main>. Settings renders five sibling blocks and
// this is only the first of them — as <main> it left the other four outside the
// landmark, so a screen reader jumping to the main content reached preferences
// and nothing else. The page now supplies one <main> around all five.
const Shell = styled.section`
  max-width: 720px;
  margin: 0 auto;
  padding: ${({ theme }) => theme.spacing["3xl"]}
    ${({ theme }) => theme.spacing["2xl"]} 0;
  /* DESIGN.md → Layout → Grid & Container: gutters drop to 16px on mobile. */
  @media (max-width: 767px) {
    padding-left: ${({ theme }) => theme.spacing.lg};
    padding-right: ${({ theme }) => theme.spacing.lg};
  }
`;

const FieldLabel = styled.span`
  font-family: ${({ theme }) => theme.typography.control.family};
  font-size: ${({ theme }) => theme.typography.control.size};
  font-weight: ${({ theme }) => theme.typography.control.weight};
  color: ${({ theme }) => theme.colors.dim};
`;

// A shrinkable track: otherwise a select's longest option sets its minimum
// width and pushes it past the panel on a narrow phone.
const Field = styled.label`
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: ${({ theme }) => theme.spacing.sm};
  margin-top: ${({ theme }) => theme.spacing["2xl"]};
`;

const Select = styled.select`
  ${boxedField}
`;

const Row = styled.div`
  display: flex;
  align-items: center;
  gap: ${({ theme }) => theme.spacing.md};
  margin-top: ${({ theme }) => theme.spacing.xl};
`;

const SavedNote = styled.span`
  font-family: ${({ theme }) => theme.typography.kicker.family};
  font-size: ${({ theme }) => theme.typography.kicker.size};
  font-weight: ${({ theme }) => theme.typography.kicker.weight};
  letter-spacing: ${({ theme }) => theme.typography.kicker.letterSpacing};
  text-transform: ${({ theme }) => theme.typography.kicker.textTransform};
  color: ${({ theme }) => theme.colors.dim};
`;

const ToggleField = styled.label`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: ${({ theme }) => theme.spacing.xl};
  margin-top: ${({ theme }) => theme.spacing["2xl"]};
  cursor: pointer;
`;

const ToggleText = styled.span`
  display: grid;
  gap: ${({ theme }) => theme.spacing.sm};
`;

const FieldHint = styled.span`
  font-family: ${({ theme }) => theme.typography.bodyMd.family};
  font-size: 13px;
  color: ${({ theme }) => theme.colors.body};
  max-width: 52ch;
`;

const Overlay = styled.div`
  position: fixed;
  inset: 0;
  z-index: 50;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: ${({ theme }) => theme.spacing["2xl"]};
  background: rgba(0, 0, 0, 0.4);
`;

const Dialog = styled.dialog`
  display: grid;
  gap: ${({ theme }) => theme.spacing.xl};
  /* A native <dialog open> defaults to position: absolute + margin: auto,
     which drops it out of the Overlay's flexbox so it can't be centred.
     Reset to a normal flex child centred by the Overlay. */
  position: static;
  margin: 0;
  width: 100%;
  max-width: 380px;
  padding: ${({ theme }) => theme.spacing["2xl"]};
  background: ${({ theme }) => theme.colors.canvas};
  border: none;
  border-radius: ${({ theme }) => theme.rounded.sm};
  box-shadow: 0 12px 40px rgba(0, 0, 0, 0.25);
  ${appear}
`;

// The question is the dialog's title, set as every dialog's title is.
const DialogText = styled.h2`
  margin: 0;
  font-family: ${({ theme }) => theme.typography.amountXl.family};
  font-size: ${({ theme }) => theme.typography.amountXl.size};
  font-weight: ${({ theme }) => theme.typography.amountXl.weight};
  letter-spacing: ${({ theme }) => theme.typography.amountXl.letterSpacing};
  color: ${({ theme }) => theme.colors.ink};
`;

const DialogInfo = styled.p`
  margin: 0;
  font-family: ${({ theme }) => theme.typography.bodyMd.family};
  font-size: 13px;
  line-height: 1.5;
  color: ${({ theme }) => theme.colors.body};

  strong {
    color: ${({ theme }) => theme.colors.ink};
  }
`;

const DialogActions = styled.div`
  display: flex;
  justify-content: flex-end;
  gap: ${({ theme }) => theme.spacing.md};
`;

type SelectOption = { value: string; label: string };

export function SettingsForm({
  action,
  currency,
  currencyOptions,
  numberFormat,
  numberFormatOptions,
  dateFormat,
  dateFormatOptions,
  transactionsEnabled,
  transfersEnabled,
  planEnabled,
  themePreference,
  monthlyReminderEnabled,
  monthlyReminderDay,
  isAiAvailable,
  aiCategorySuggestionsEnabled,
}: {
  action: (formData: FormData) => Promise<void>;
  currency: string;
  currencyOptions: SelectOption[];
  numberFormat: string;
  numberFormatOptions: SelectOption[];
  dateFormat: string;
  dateFormatOptions: SelectOption[];
  transactionsEnabled: boolean;
  transfersEnabled: boolean;
  planEnabled: boolean;
  themePreference: ThemePreference;
  monthlyReminderEnabled: boolean;
  monthlyReminderDay: number;
  // Whether the server holds an Anthropic key. Without one the switch is not
  // shown at all: the feature does not exist (ADR-005).
  isAiAvailable: boolean;
  aiCategorySuggestionsEnabled: boolean;
}) {
  const router = useRouter();
  const [savePending, startSave] = useTransition();
  const [justSaved, setJustSaved] = useState(false);
  const [currencyValue, setCurrencyValue] = useState(currency);
  const [numberFormatValue, setNumberFormatValue] = useState(numberFormat);
  const [dateFormatValue, setDateFormatValue] = useState(dateFormat);

  // Format changes persist immediately on change (no Save button): build the
  // form data from the current selections, with the one just changed, and
  // call the action.
  const persistFormat = (
    change: Partial<{
      currency: string;
      numberFormat: string;
      dateFormat: string;
    }>,
  ) => {
    const formData = new FormData();
    formData.set("currency", change.currency ?? currencyValue);
    formData.set("numberFormat", change.numberFormat ?? numberFormatValue);
    formData.set("dateFormat", change.dateFormat ?? dateFormatValue);
    setJustSaved(false);
    startSave(async () => {
      await action(formData);
      setJustSaved(true);
    });
  };

  // The transactions toggle persists immediately behind a confirm dialog.
  // `enabled` is the displayed state;
  // committedRef holds the last persisted value to revert to on cancel.
  const [enabled, setEnabled] = useState(transactionsEnabled);
  const committedRef = useRef(transactionsEnabled);
  const [confirming, setConfirming] = useState(false);
  const [togglePending, startToggle] = useTransition();

  // Changing the toggle optimistically moves it and opens the dialog; only
  // Confirm persists, Cancel reverts to the last committed value.
  const onToggle = (next: boolean) => {
    setEnabled(next);
    setConfirming(true);
  };
  const cancelToggle = () => {
    setEnabled(committedRef.current);
    setConfirming(false);
  };
  const confirmToggle = () => {
    setConfirming(false);
    const value = enabled;
    startToggle(async () => {
      await toggleTransactions(value);
      committedRef.current = value;
      router.refresh();
    });
  };

  const enabling = enabled && !committedRef.current;
  const disabling = !enabled && committedRef.current;

  // The transfers toggle persists immediately (low-risk; no confirm dialog). It
  // is subordinate to transactions — only meaningful when transactions is on.
  const [transfersOn, setTransfersOn] = useState(transfersEnabled);
  const [transfersPending, startTransfers] = useTransition();
  const onToggleTransfers = (next: boolean) => {
    setTransfersOn(next);
    startTransfers(async () => {
      await toggleTransfers(next);
      router.refresh();
    });
  };

  // Persists at once like transfers. Off stops new calls only.
  const [aiOn, setAiOn] = useState(aiCategorySuggestionsEnabled);
  const [aiPending, startAi] = useTransition();
  const onToggleAi = (next: boolean) => {
    setAiOn(next);
    startAi(async () => {
      await toggleAiCategorySuggestions(next);
      router.refresh();
    });
  };

  // Hiding Plan deletes nothing, so like transfers it persists at once, with
  // no confirm dialog.
  const [planOn, setPlanOn] = useState(planEnabled);
  const [planPending, startPlan] = useTransition();
  const onTogglePlan = (next: boolean) => {
    setPlanOn(next);
    startPlan(async () => {
      await togglePlan(next);
      router.refresh();
    });
  };

  // Persists immediately like the other preferences. The scheme itself is
  // applied by the server on the next render (it writes data-theme onto
  // <html>), so there is no client-side theme state to keep in sync — which is
  // also why there is no flash on a fresh load.
  const [themeValue, setThemeValue] =
    useState<ThemePreference>(themePreference);
  const [themePending, startTheme] = useTransition();
  const onChangeTheme = (next: ThemePreference) => {
    setThemeValue(next);
    startTheme(async () => {
      await setThemePreference(next);
      router.refresh();
    });
  };

  // The reminder is the only thing the app does that reaches the user
  // unprompted, so it is opt-in and persists the moment it's switched — no Save
  // button standing between someone and turning email off.
  const [reminderOn, setReminderOn] = useState(monthlyReminderEnabled);
  const [reminderPending, startReminder] = useTransition();
  const onToggleReminder = (next: boolean) => {
    setReminderOn(next);
    startReminder(async () => {
      await toggleMonthlyReminder(next);
      router.refresh();
    });
  };

  const [reminderDay, setReminderDay] = useState(monthlyReminderDay);
  const [dayPending, startDay] = useTransition();
  const onChangeReminderDay = (next: ReminderDay) => {
    setReminderDay(next);
    startDay(async () => {
      await setMonthlyReminderDay(next);
      router.refresh();
    });
  };

  return (
    <Shell>
      <PageHeader
        eyebrow="Preferences"
        title="Settings"
        lead="App-wide preferences for your account."
      />
      <SettingsCard>
        <SectionHeading>Format</SectionHeading>
        <Field>
          <FieldLabel>Currency</FieldLabel>
          <Select
            name="currency"
            value={currencyValue}
            disabled={savePending}
            onChange={(event) => {
              const next = event.target.value;
              setCurrencyValue(next);
              persistFormat({ currency: next });
            }}
          >
            {currencyOptions.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field>
          <FieldLabel>Number format</FieldLabel>
          <Select
            name="numberFormat"
            value={numberFormatValue}
            disabled={savePending}
            onChange={(event) => {
              const next = event.target.value;
              setNumberFormatValue(next);
              persistFormat({ numberFormat: next });
            }}
          >
            {numberFormatOptions.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field>
          <FieldLabel>Date format</FieldLabel>
          <Select
            name="dateFormat"
            value={dateFormatValue}
            disabled={savePending}
            onChange={(event) => {
              const next = event.target.value;
              setDateFormatValue(next);
              persistFormat({ dateFormat: next });
            }}
          >
            {dateFormatOptions.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </Select>
        </Field>
        {(savePending || justSaved) && (
          <Row>
            <SavedNote>{savePending ? "Saving…" : "Saved"}</SavedNote>
          </Row>
        )}
      </SettingsCard>

      <SettingsCard>
        <SectionHeading>Appearance</SectionHeading>
        <Field>
          <FieldLabel>Colour scheme</FieldLabel>
          <Select
            name="themePreference"
            value={themeValue}
            disabled={themePending}
            onChange={(event) =>
              onChangeTheme(event.target.value as ThemePreference)
            }
          >
            {THEME_PREFERENCES.map((preference) => (
              <option key={preference} value={preference}>
                {THEME_PREFERENCE_LABELS[preference]}
              </option>
            ))}
          </Select>
          <FieldHint>
            Match my system follows your device, and changes with it.
          </FieldHint>
        </Field>
      </SettingsCard>

      <SettingsCard>
        <SectionHeading>Transactions</SectionHeading>
        <ToggleField>
          <ToggleText>
            <FieldLabel>Track transactions</FieldLabel>
            <FieldHint>
              Import statements and file each line, and your budget’s actuals
              add themselves up. Leave it off to type actuals by hand.
            </FieldHint>
          </ToggleText>
          <Switch
            aria-label="Track transactions"
            checked={enabled}
            disabled={togglePending}
            onChange={(event) => onToggle(event.target.checked)}
          />
        </ToggleField>

        <ToggleField>
          <ToggleText>
            <FieldLabel>Transfers and saving</FieldLabel>
            <FieldHint>
              Mark money moved between your own accounts, such as Current to
              ISA, so it stays out of income and spending. Needs transactions
              on.
            </FieldHint>
          </ToggleText>
          <Switch
            aria-label="Transfers and saving"
            checked={transfersOn}
            disabled={transfersPending || !enabled}
            onChange={(event) => onToggleTransfers(event.target.checked)}
          />
        </ToggleField>

        {isAiAvailable && (
          <ToggleField>
            <ToggleText>
              <FieldLabel>Suggest categories with AI</FieldLabel>
              <FieldHint>
                Sends merchant names (with numbers removed), whether money went
                in or out, and your category names to Anthropic, a US company,
                to suggest categories. Never amounts, dates, account names or
                your email. Rows that look like payments to or from people are
                skipped, though a check like this can miss some.
              </FieldHint>
            </ToggleText>
            <Switch
              aria-label="Suggest categories with AI"
              checked={aiOn}
              disabled={aiPending || !enabled}
              onChange={(event) => onToggleAi(event.target.checked)}
            />
          </ToggleField>
        )}
      </SettingsCard>

      <SettingsCard>
        <SectionHeading>Plan</SectionHeading>
        <ToggleField>
          <ToggleText>
            <FieldLabel>Show Plan</FieldLabel>
            <FieldHint>
              Your accounts and budget projected forward, to see whether the
              money lasts. Switched off, Plan leaves the menus and your plan is
              kept until you switch it back on.
            </FieldHint>
          </ToggleText>
          <Switch
            aria-label="Show Plan"
            checked={planOn}
            disabled={planPending}
            onChange={(event) => onTogglePlan(event.target.checked)}
          />
        </ToggleField>
      </SettingsCard>

      <SettingsCard>
        <SectionHeading>Reminders</SectionHeading>
        <ToggleField>
          <ToggleText>
            <FieldLabel>Monthly reminder email</FieldLabel>
            <FieldHint>
              One email a month to say your statement is ready. It carries no
              figures, and every email has a one-click way out.
            </FieldHint>
          </ToggleText>
          <Switch
            aria-label="Monthly reminder email"
            checked={reminderOn}
            disabled={reminderPending}
            onChange={(event) => onToggleReminder(event.target.checked)}
          />
        </ToggleField>

        {reminderOn && (
          <Field>
            <FieldLabel>Send on</FieldLabel>
            <Select
              name="monthlyReminderDay"
              value={String(reminderDay)}
              disabled={dayPending}
              onChange={(event) =>
                onChangeReminderDay(Number(event.target.value) as ReminderDay)
              }
            >
              {REMINDER_DAYS.map((day) => (
                <option key={day} value={day}>
                  {REMINDER_DAY_LABELS[day]}
                </option>
              ))}
            </Select>
            <FieldHint>
              Pick a day a few days after your statement usually closes, so
              there's something to import when it arrives.
            </FieldHint>
          </Field>
        )}
      </SettingsCard>

      {confirming && (
        <Overlay
          onClick={(event) => {
            if (event.target === event.currentTarget) cancelToggle();
          }}
        >
          <Dialog open>
            <DialogText>
              {enabling ? "Turn Transactions on?" : "Turn Transactions off?"}
            </DialogText>
            {enabling && (
              <DialogInfo>
                Adds the Transactions page to the nav, lets you import bank
                statements, and switches each budget category’s <em>actual</em>{" "}
                to the sum of its categorised transactions (the actual column
                becomes read-only). Your existing manual actuals are kept, not
                overwritten.
              </DialogInfo>
            )}
            {disabling && (
              <DialogInfo>
                Hides the Transactions page and makes the budget’s{" "}
                <em>actual</em> column editable again, showing your
                manually-entered values. Your imported transactions and
                categories are kept — they’ll reappear if you switch it back on.
              </DialogInfo>
            )}
            <DialogActions>
              <Button variant="outline" type="button" onClick={cancelToggle}>
                Cancel
              </Button>
              <Button
                type="button"
                onClick={confirmToggle}
                disabled={togglePending}
              >
                Confirm
              </Button>
            </DialogActions>
          </Dialog>
        </Overlay>
      )}
    </Shell>
  );
}
