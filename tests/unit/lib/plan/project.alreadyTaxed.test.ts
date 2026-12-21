import { project } from "@/lib/plan/project";
import type {
  AssetInput,
  IncomeInput,
  PlanInput,
  YearProjection,
} from "@/lib/plan/types";
import { grossFor, taxOn } from "@/lib/tax/compute";

// Budget salary is take-home pay. If the engine taxes it again, a user is
// shown thousands a year less than they are paid. If it treats it as tax-free,
// the income and withdrawals beside it get the personal allowance and the
// lower bands a second time, and a plan that fails looks as if it works.

const base = (over: Partial<PlanInput> = {}): PlanInput => ({
  currentAge: 40,
  startYear: 2026,
  retirementAge: 65,
  planToAge: 40,
  inflationPct: 0,
  defaultReturnPct: 0,
  taxRegime: "RUK",
  thresholdsInflationLinked: true,
  assets: [],
  liabilities: [],
  incomes: [],
  expenses: [],
  events: [],
  ...over,
});

const yearOf = (input: PlanInput, index = 0): YearProjection => {
  const year = project(input).years[index];
  if (!year) throw new Error(`no projection year at index ${index}`);
  return year;
};

const takeHome = (annualAmount: number): IncomeInput => ({
  id: "pay",
  label: "Salary",
  kind: "SALARY",
  annualAmount,
  growth: { kind: "NONE" },
  taxable: false,
});

const sideIncome = (annualAmount: number): IncomeInput => ({
  id: "side",
  label: "Freelance",
  kind: "SELF_EMPLOYMENT",
  annualAmount,
  growth: { kind: "NONE" },
  taxable: true,
});

const sipp: AssetInput = {
  id: "sipp",
  label: "SIPP",
  wrapper: "PENSION",
  openingValue: 200000,
  minAccessAge: 40,
  drawdownPriority: 0,
};

const living = (annualAmount: number) => ({
  id: "e",
  label: "Living",
  annualAmount,
  inflationLinked: false,
});

describe("pay that arrives already taxed", () => {
  it("spends £48,000 of take-home pay as £48,000", () => {
    const y = yearOf(base({ incomes: [takeHome(48000)] }));

    expect(y.grossIncome).toBe(48000);
    expect(y.tax).toBe(0);
    expect(y.netIncome).toBe(48000);
  });

  // £48,000 in hand is £59,053 before tax, a higher-rate payer. Every pound
  // of the £10,000 on top is taxed at 40%: the pay already used the allowance.
  it("taxes side income on top of the pay, not from £0", () => {
    const y = yearOf(base({ incomes: [takeHome(48000), sideIncome(10000)] }));

    expect(y.tax).toBe(4000);
    expect(y.netIncome).toBe(54000);
  });

  // £18,000 of pension in hand is £19,357 before tax, past the allowance. The
  // further £12,000 the year needs costs £15,000 out of the pot at 20%.
  it("taxes a pension withdrawal on top of a pension paid after tax", () => {
    const y = yearOf(
      base({
        incomes: [{ ...takeHome(18000), kind: "DB_PENSION" }],
        expenses: [living(30000)],
        assets: [sipp],
      }),
    );

    expect(y.shortfall).toBe(false);
    expect(y.withdrawals).toBe(15000);
    expect(y.tax).toBe(3000);
  });

  // One year, three sources: the withdrawal sits above the pay and the side
  // income together.
  it("stacks a withdrawal on the pay and the taxable income of the same year", () => {
    const y = yearOf(
      base({
        incomes: [takeHome(30000), sideIncome(10000)],
        expenses: [living(48000)],
        assets: [sipp],
      }),
    );

    const ctx = { year: "2025/26", regime: "RUK", thresholdScale: 1 } as const;
    const payBeforeTax = grossFor({
      net: 30000,
      alreadyTaxed: 0,
      ...ctx,
    }).gross;
    const before = payBeforeTax + 10000;
    expect(y.tax).toBe(
      taxOn({ income: before + y.withdrawals, ...ctx }).tax -
        taxOn({ income: payBeforeTax, ...ctx }).tax,
    );
    expect(y.withdrawals - y.tax + 30000 + 10000).toBe(48000);
  });

  // Gifts, benefits and ISA income: nothing was ever due, so the £20,000
  // beside them still gets the whole allowance. (20,000 − 12,570) × 20%.
  it("leaves tax-free income out of the bands", () => {
    const y = yearOf(
      base({
        incomes: [
          { ...takeHome(12000), kind: "OTHER", label: "Gift" },
          sideIncome(20000),
        ],
      }),
    );

    expect(y.tax).toBe(1486);
  });

  // £37,400 in hand is £43,817 before tax in Scotland, just inside the 42%
  // band, and £43,608 in the rest of the UK. Worked back with the wrong
  // regime, part of the £1,000 on top would be taxed at 21%.
  it("works back from take-home pay through the plan's own regime", () => {
    const y = yearOf(
      base({
        taxRegime: "SCOTLAND",
        incomes: [takeHome(37400), sideIncome(1000)],
      }),
    );

    expect(y.tax).toBe(420);
  });

  // Year 1 of 10% inflation lifts the higher-rate threshold to £55,297. The
  // pay must be worked back against that same lifted table, or the side
  // income is split across the bands at the wrong point.
  it("works back from take-home pay against the year's inflated thresholds", () => {
    const y = yearOf(
      base({
        planToAge: 41,
        inflationPct: 10,
        incomes: [takeHome(40000), sideIncome(10000)],
      }),
      1,
    );

    const ctx = {
      year: "2025/26",
      regime: "RUK",
      thresholdScale: 1.1,
    } as const;
    const payBeforeTax = grossFor({
      net: 40000,
      alreadyTaxed: 0,
      ...ctx,
    }).gross;
    const expected =
      taxOn({ income: payBeforeTax + 10000, ...ctx }).tax -
      taxOn({ income: payBeforeTax, ...ctx }).tax;
    expect(y.tax).toBe(expected);
    expect(y.tax).toBe(2249);
  });
});
