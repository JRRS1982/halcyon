/** @jest-environment jsdom */

import { fireEvent, render, screen } from "@testing-library/react";
import type { ReactElement } from "react";
import { ThemeProvider } from "styled-components";
import { MonthStepper } from "@/components/sheet/MonthStepper";
import { theme } from "@/lib/theme";

const renderWithTheme = (ui: ReactElement) =>
  render(<ThemeProvider theme={theme}>{ui}</ThemeProvider>);

const renderStepper = (year: number, month: number, label: string) => {
  const onNavigate = jest.fn();
  renderWithTheme(
    <MonthStepper
      year={year}
      month={month}
      label={label}
      onNavigate={onNavigate}
    />,
  );
  return onNavigate;
};

describe("MonthStepper", () => {
  beforeAll(() => {
    jest.useFakeTimers({ now: new Date(Date.UTC(2026, 10, 15)) });
  });
  afterAll(() => {
    jest.useRealTimers();
  });

  it("reads Today, previous, month, next — the tab order the arrows flank", () => {
    renderStepper(2026, 4, "May 2026");
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual([
      "Today",
      "◀",
      "May 2026 ▾",
      "▶",
    ]);
  });

  it("steps one month either way across a year boundary", () => {
    const onNavigate = renderStepper(2026, 0, "January 2026");
    fireEvent.click(screen.getByRole("button", { name: "Previous month" }));
    expect(onNavigate).toHaveBeenLastCalledWith(2025, 11);

    fireEvent.click(screen.getByRole("button", { name: "Next month" }));
    expect(onNavigate).toHaveBeenLastCalledWith(2026, 1);
  });

  it("goes to the current month", () => {
    const onNavigate = renderStepper(2026, 4, "May 2026");
    fireEvent.click(screen.getByRole("button", { name: "Today" }));
    expect(onNavigate).toHaveBeenLastCalledWith(2026, 10);
  });

  it("disables Today on the current month", () => {
    renderStepper(2026, 10, "November 2026");
    expect(screen.getByRole("button", { name: "Today" })).toBeDisabled();
  });

  it("picks a month in another year and closes the picker", () => {
    const onNavigate = renderStepper(2026, 4, "May 2026");
    fireEvent.click(screen.getByRole("button", { name: "May 2026 ▾" }));
    fireEvent.click(screen.getByRole("button", { name: "Previous year" }));
    fireEvent.click(screen.getByRole("button", { name: "Mar" }));

    expect(onNavigate).toHaveBeenLastCalledWith(2025, 2);
    expect(
      screen.queryByRole("group", { name: "Pick period" }),
    ).not.toBeInTheDocument();
  });

  // A picker that ignored clicks elsewhere would sit over the sheet until the
  // user found the label again.
  it("closes the picker on a click outside it, and not on one inside", () => {
    renderStepper(2026, 4, "May 2026");
    fireEvent.click(screen.getByRole("button", { name: "May 2026 ▾" }));
    const picker = screen.getByRole("group", { name: "Pick period" });

    fireEvent.mouseDown(screen.getByRole("button", { name: "Next year" }));
    expect(picker).toBeInTheDocument();

    fireEvent.mouseDown(document.body);
    expect(
      screen.queryByRole("group", { name: "Pick period" }),
    ).not.toBeInTheDocument();
  });
});
