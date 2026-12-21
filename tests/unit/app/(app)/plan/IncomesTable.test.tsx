/** @jest-environment jsdom */

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ThemeProvider } from "styled-components";
import { IncomeFields } from "@/app/(app)/plan/IncomesTable";
import type { SerializedPlanIncome } from "@/app/(app)/plan/serialized";
import { theme } from "@/lib/theme";

// If this wording is wrong, a user reads their take-home pay as "tax-free"
// and cannot tell whether the plan is about to take tax off it.

const updatePlanIncome = jest.fn().mockResolvedValue(undefined);
jest.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: jest.fn() }),
}));
jest.mock("@/app/(app)/plan/actions", () => ({
  createPlanIncome: jest.fn(),
  updatePlanIncome: (...a: unknown[]) => updatePlanIncome(...a),
}));

const salary: SerializedPlanIncome = {
  id: "inc-1",
  label: "Salary",
  kind: "SALARY",
  annualAmount: 48000,
  startAge: null,
  endAge: 67,
  growthKind: "INFLATION",
  growthPct: null,
  taxable: false,
};

const renderFields = (income: SerializedPlanIncome) =>
  render(
    <ThemeProvider theme={theme}>
      <IncomeFields income={income} />
    </ThemeProvider>,
  );

const openTax = () =>
  fireEvent.click(screen.getByRole("button", { name: "Tax" }));

const chosen = () =>
  screen
    .getAllByRole<HTMLOptionElement>("option")
    .filter((option) => option.selected)
    .map((option) => option.textContent);

beforeEach(() => updatePlanIncome.mockClear());

describe("IncomeFields: how an amount meets tax", () => {
  it("calls take-home pay already taxed, never tax-free", () => {
    renderFields(salary);

    expect(screen.getByText("already taxed")).toBeInTheDocument();
    openTax();
    expect(chosen()).toContain("Already taxed");
    expect(screen.queryByText(/tax-free/i)).not.toBeInTheDocument();
  });

  it("says the plan will take tax off an amount entered before tax", () => {
    renderFields({ ...salary, taxable: true });

    expect(screen.getByText("before tax")).toBeInTheDocument();
    openTax();
    expect(chosen()).toContain("Before tax");
    expect(screen.getByText(/takes income tax off/i)).toBeInTheDocument();
  });

  // Gifts, benefits and ISA income sit under Other: for those, and only
  // those, tax-free is the true description.
  it("calls an untaxed Other income tax-free", () => {
    renderFields({ ...salary, kind: "OTHER" });

    expect(screen.getByText("tax-free")).toBeInTheDocument();
    openTax();
    expect(chosen()).toContain("Tax-free");
  });

  // If this is wrong, a screen reader user hears "Already taxed" without
  // being told what the plan then does with the amount.
  it("reads the note on what the plan does with the field itself", () => {
    renderFields(salary);
    openTax();

    expect(screen.getByLabelText("This amount is")).toHaveAccessibleDescription(
      "The plan uses it as it is, and taxes your other income on top of it.",
    );
  });

  it("saves the row as taxable when the amount is changed to before tax", async () => {
    renderFields(salary);
    openTax();

    fireEvent.change(screen.getByLabelText("This amount is"), {
      target: {
        value: screen.getByRole<HTMLOptionElement>("option", {
          name: "Before tax",
        }).value,
      },
    });

    await waitFor(() =>
      expect(updatePlanIncome).toHaveBeenCalledWith(
        expect.objectContaining({ incomeId: "inc-1", taxable: true }),
      ),
    );
  });

  it("saves the row as untaxed when the amount is changed to already taxed", async () => {
    renderFields({ ...salary, taxable: true });
    openTax();

    fireEvent.change(screen.getByLabelText("This amount is"), {
      target: {
        value: screen.getByRole<HTMLOptionElement>("option", {
          name: "Already taxed",
        }).value,
      },
    });

    await waitFor(() =>
      expect(updatePlanIncome).toHaveBeenCalledWith(
        expect.objectContaining({ incomeId: "inc-1", taxable: false }),
      ),
    );
  });
});
