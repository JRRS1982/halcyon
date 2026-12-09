// If this is wrong, a user turns on AI suggestions without being told what
// leaves the app and who receives it, or sees a switch for a feature the
// server cannot run.
import { fireEvent, render, screen } from "@testing-library/react";
import { ThemeProvider } from "styled-components";
import { toggleAiCategorySuggestions } from "@/app/(app)/settings/actions";
import { SettingsForm } from "@/app/(app)/settings/SettingsForm";
import { theme } from "@/lib/theme";

jest.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: jest.fn(), push: jest.fn() }),
}));
jest.mock("@/app/(app)/settings/actions", () => ({
  toggleAiCategorySuggestions: jest.fn(async () => {}),
  togglePlan: jest.fn(),
  toggleTransactions: jest.fn(),
  toggleTransfers: jest.fn(),
  setThemePreference: jest.fn(),
  toggleMonthlyReminder: jest.fn(),
  setMonthlyReminderDay: jest.fn(),
}));

const DISCLOSURE =
  "Sends merchant names (with numbers removed), whether money went in or out, and your category names to Anthropic, a US company, to suggest categories. Never amounts, dates, account names or your email. Rows that look like payments to or from people are skipped, though a check like this can miss some.";

const renderForm = (over: { isAiAvailable: boolean; enabled?: boolean }) =>
  render(
    <ThemeProvider theme={theme}>
      <SettingsForm
        action={jest.fn()}
        currency="GBP"
        currencyOptions={[{ value: "GBP", label: "GBP" }]}
        numberFormat="UK"
        numberFormatOptions={[{ value: "UK", label: "UK" }]}
        dateFormat="DMY"
        dateFormatOptions={[{ value: "DMY", label: "DMY" }]}
        transactionsEnabled
        transfersEnabled
        planEnabled
        themePreference="SYSTEM"
        monthlyReminderEnabled={false}
        monthlyReminderDay={1}
        isAiAvailable={over.isAiAvailable}
        aiCategorySuggestionsEnabled={over.enabled ?? false}
      />
    </ThemeProvider>,
  );

describe("SettingsForm AI suggestions switch", () => {
  test("is absent when the server has no Anthropic key", () => {
    renderForm({ isAiAvailable: false });

    expect(
      screen.queryByRole("checkbox", { name: "Suggest categories with AI" }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText(/Anthropic/)).not.toBeInTheDocument();
  });

  test("says plainly what is sent, and to whom", () => {
    renderForm({ isAiAvailable: true });

    expect(
      screen.getByRole("checkbox", { name: "Suggest categories with AI" }),
    ).not.toBeChecked();
    expect(screen.getByText(DISCLOSURE)).toBeInTheDocument();
  });

  test("turning it on records the choice", () => {
    renderForm({ isAiAvailable: true });

    fireEvent.click(
      screen.getByRole("checkbox", { name: "Suggest categories with AI" }),
    );

    expect(toggleAiCategorySuggestions).toHaveBeenCalledWith(true);
  });
});
