// src/lib/plan/tax.ts
import type { IncomeInput, Wrapper } from "./types";

// Which wrappers are taxed when money comes *out*. Nothing to do with bands —
// the band arithmetic lives in src/lib/tax/.
export const isTaxableOnWithdrawal = (wrapper: Wrapper): boolean =>
  wrapper === "PENSION" || wrapper === "GIA";

export type TaxTreatment = "BEFORE_TAX" | "ALREADY_TAXED" | "TAX_FREE";

/**
 * How an income row meets income tax.
 *
 * `taxable` says whether the plan takes tax off the amount. When it does not,
 * the kind says why. Pay, pensions, trading and rent are always inside income
 * tax, so an untaxed amount of one of those can only be what was left after
 * the tax was taken: spent as it is, while still using up the allowance and
 * the lower bands (see project.ts). Other is where money that was never
 * taxable sits (gifts, benefits, ISA income), and it uses up nothing.
 */
export const taxTreatmentOf = ({
  kind,
  taxable,
}: Pick<IncomeInput, "kind" | "taxable">): TaxTreatment => {
  if (taxable) return "BEFORE_TAX";
  return kind === "OTHER" ? "TAX_FREE" : "ALREADY_TAXED";
};
