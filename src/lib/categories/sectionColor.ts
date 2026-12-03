import { theme } from "@/lib/theme";
import { type CategorySection, sectionLabel } from "./sections";

// Each section's colour code: the budget sheet's subhead bar and share bars,
// and the dot beside a category wherever one is named. Spending sections share
// theirs with the dashboard's charts; income sections take the hue the plan's
// cash-flow chart gives the same kind of income, so Salary is one colour
// wherever it appears.
export const SECTION_COLOR: Record<CategorySection, string> = {
  FIXED: theme.colors.sectionFixed,
  VARIABLE: theme.colors.sectionVariable,
  DISCRETIONARY: theme.colors.sectionDiscretionary,
  SALARY: theme.colors.chartIsa,
  SIDE_INCOME: theme.colors.chartOtherAsset,
  INVESTMENTS: theme.colors.chartCash,
  PENSIONS: theme.colors.chartDbPension,
  OTHER: theme.colors.chartGia,
};

// A transfer or repayment is keyed on an account, not a category, so it has
// no section; it takes its own colour.
export const TRANSFER_COLOR = theme.colors.transfer;

const BY_LABEL = new Map(
  (Object.keys(SECTION_COLOR) as CategorySection[]).map((section) => [
    sectionLabel(section),
    SECTION_COLOR[section],
  ]),
);

/**
 * The section colour for a section's human label ("Variable"), as the ledger
 * carries it. Expense and income labels never overlap, so a label names one
 * section. Undefined for a label no section has.
 */
export const sectionColorForLabel = (label: string): string | undefined =>
  BY_LABEL.get(label);
