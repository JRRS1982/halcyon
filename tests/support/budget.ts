import { createItemForMonth } from "@/app/(app)/budget/actions";
import type { CreateItemForMonthInput } from "@/lib/budget/schemas";

/** Adds a budget row a test needs to exist, failing loudly if it is refused. */
export async function addRow(input: CreateItemForMonthInput) {
  const outcome = await createItemForMonth(input);
  if (!outcome.ok) throw new Error(outcome.reason);
  return outcome;
}
