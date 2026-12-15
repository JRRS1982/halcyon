"use server";

import { after } from "next/server";
import { z } from "zod";
import { isAiConfigured } from "@/lib/ai/client";
import { getCurrentUserSettings } from "@/lib/settings/server";
import { transactionsAction } from "@/lib/transactions/action";
import type { RunSummary, StartResult } from "@/lib/transactions/aiNotice";
import { readRun, startRun } from "@/lib/transactions/aiRun";

// AI category suggestions (ADR-005). One action for both triggers: after an
// import (with its batch) and the ledger's Suggest categories (without one).
// It answers as soon as the run is planned; the calls to Anthropic carry on
// after the response, inside the page's maxDuration, so the import never
// waits on them and closing the tab does not stop them.

const startSchema = z.object({ batchId: z.string().uuid().optional() });

/**
 * Starts suggestions for the user's uncategorised rows (in `batchId` when
 * given). After an import, merchants the AI has already found no fit for are
 * left out; Suggest categories asks about them again. Refuses before any work
 * when the switch is off or no key is set.
 */
export async function startAiSuggestions(
  input: z.input<typeof startSchema>,
): Promise<StartResult> {
  return transactionsAction(input, {
    schema: startSchema,
    affects: [],
    run: async ({ userId, input: { batchId } }) => {
      const { aiCategorySuggestionsEnabled } = await getCurrentUserSettings();
      if (!aiCategorySuggestionsEnabled || !isAiConfigured())
        return { status: "off" };

      const { result, execute } = await startRun(userId, {
        batchId,
        isAutomatic: batchId !== undefined,
      });
      if (execute) after(execute);
      return result;
    },
  });
}

/** How far the user's run `runId` has got; null for someone else's run. */
export async function readAiSuggestions(
  runId: string,
): Promise<RunSummary | null> {
  return transactionsAction(runId, {
    schema: z.string().uuid(),
    affects: [],
    run: ({ userId, input }) => readRun(userId, input),
  });
}
