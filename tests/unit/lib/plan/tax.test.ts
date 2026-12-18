// src/lib/plan/tax.test.ts
import { isTaxableOnWithdrawal, taxTreatmentOf } from "@/lib/plan/tax";
import type { IncomeKind } from "@/lib/plan/types";

describe("isTaxableOnWithdrawal", () => {
  it("PENSION and GIA are taxed on withdrawal; ISA/CASH are not", () => {
    expect(isTaxableOnWithdrawal("PENSION")).toBe(true);
    expect(isTaxableOnWithdrawal("GIA")).toBe(true);
    expect(isTaxableOnWithdrawal("ISA")).toBe(false);
    expect(isTaxableOnWithdrawal("CASH")).toBe(false);
  });
});

// If this is wrong, a user's take-home pay is taxed a second time, or the
// income beside it is handed the personal allowance twice.
describe("taxTreatmentOf", () => {
  const KINDS: IncomeKind[] = [
    "SALARY",
    "SELF_EMPLOYMENT",
    "STATE_PENSION",
    "DB_PENSION",
    "RENTAL",
    "OTHER",
  ];

  it("takes tax off any amount entered before tax", () => {
    for (const kind of KINDS) {
      expect(taxTreatmentOf({ kind, taxable: true })).toBe("BEFORE_TAX");
    }
  });

  it("reads pay, pensions, trading and rent entered after tax as already taxed", () => {
    for (const kind of KINDS.filter((k) => k !== "OTHER")) {
      expect(taxTreatmentOf({ kind, taxable: false })).toBe("ALREADY_TAXED");
    }
  });

  // Gifts, benefits and ISA income live under Other: nothing was ever due on
  // them, so they must not be treated as pay that used up the bands.
  it("reads an untaxed Other income as tax-free", () => {
    expect(taxTreatmentOf({ kind: "OTHER", taxable: false })).toBe("TAX_FREE");
  });
});
