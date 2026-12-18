import {
  drawdownPriorityFor,
  incomeKindFor,
  incomeTaxableFor,
} from "@/lib/plan/realityDefaults";

// These two maps were carried by the deleted src/lib/plan/seed.ts and dropped
// when creating a plan became a Sync. They are addition-time starting points,
// never re-applied to an existing row — see RealityDefaults in sync.ts.
describe("drawdownPriorityFor", () => {
  it("draws cash first and property last", () => {
    expect(drawdownPriorityFor("CURRENT")).toBe(0);
    expect(drawdownPriorityFor("MEDIUM_TERM")).toBe(1);
    expect(drawdownPriorityFor("LONG_TERM")).toBe(2);
    expect(drawdownPriorityFor("OTHER")).toBe(3);
    expect(drawdownPriorityFor("PROPERTY")).toBe(9);
  });
});

describe("incomeKindFor", () => {
  it("maps each budget income section to a plan income kind", () => {
    expect(incomeKindFor("SALARY")).toBe("SALARY");
    expect(incomeKindFor("PENSIONS")).toBe("DB_PENSION");
    expect(incomeKindFor("SIDE_INCOME")).toBe("SELF_EMPLOYMENT");
    expect(incomeKindFor("INVESTMENTS")).toBe("OTHER");
    expect(incomeKindFor("OTHER")).toBe("OTHER");
  });

  it("reads an expense section reaching here as OTHER rather than crashing", () => {
    expect(incomeKindFor("FIXED")).toBe("OTHER");
  });
});

// Budget income is what reached the bank. If a section that arrives taxed is
// marked taxable here, the plan takes income tax off take-home pay.
describe("incomeTaxableFor", () => {
  it("leaves salary and pensions alone: PAYE took the tax before they were paid", () => {
    expect(incomeTaxableFor("SALARY")).toBe(false);
    expect(incomeTaxableFor("PENSIONS")).toBe(false);
  });

  it("takes tax off side, investment and other income, which are paid before tax", () => {
    expect(incomeTaxableFor("SIDE_INCOME")).toBe(true);
    expect(incomeTaxableFor("INVESTMENTS")).toBe(true);
    expect(incomeTaxableFor("OTHER")).toBe(true);
  });

  it("reads an expense section reaching here as taxable rather than crashing", () => {
    expect(incomeTaxableFor("FIXED")).toBe(true);
  });
});
