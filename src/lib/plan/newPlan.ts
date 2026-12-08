// What a new plan starts with, before Sync fills in its rows. One builder for
// createPlan and the demo seed, so the plan the marketing plates show cannot
// drift from the one a user gets.

import type { Prisma } from "@prisma/client";

// Seeded at create time, then edited in the Assumptions panel.
export const DEFAULT_RETIREMENT_AGE = 67;

const PLAN_TO_AGE = 95; // Plan.planToAge's schema default

/** The New car event's default age: five years from now, inside the plan. */
export function defaultCarAge(dateOfBirth: Date, today = new Date()): number {
  const currentAge = today.getUTCFullYear() - dateOfBirth.getUTCFullYear();
  return Math.min(currentAge + 5, PLAN_TO_AGE - 1);
}

export function newPlanData(input: {
  userId: string;
  dateOfBirth: Date;
  retirementAge: number;
  carAge: number;
}) {
  return {
    userId: input.userId,
    dateOfBirth: input.dateOfBirth,
    retirementAge: input.retirementAge,
    returnSpreadPct: 2,
    statePensionAge: 67,
    // UK full new State Pension (approx 2024/25); user edits this in Phase 1b.
    statePensionAnnual: 11500,
    // ONS-ish default life expectancy; user edits in the Assumptions panel.
    expectedDeathAge: 90,
    events: {
      create: [
        {
          label: "New car",
          age: input.carAge,
          direction: "OUTFLOW",
          amount: 15000,
        },
      ],
    },
  } satisfies Prisma.PlanUncheckedCreateInput;
}
