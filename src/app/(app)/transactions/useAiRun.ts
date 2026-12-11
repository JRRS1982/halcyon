"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { runNotice, startNotice } from "@/lib/transactions/aiNotice";
import { readAiSuggestions, startAiSuggestions } from "./aiActions";

// How often a running run is checked. Each check that finds new answers
// refreshes the ledger, so rows fill in batch by batch.
const POLL_MS = 1500;

const FAILED = "We couldn't reach the AI just now. Try again in a minute.";

export type AiRun = {
  /** Starts suggestions: for an import's rows, or every uncategorised row. */
  start: (batchId?: string) => Promise<void>;
  isRunning: boolean;
  notice: string | null;
};

/**
 * The ledger's side of an AI suggestion run (ADR-005): starts one, follows it
 * while it runs (also one already running when the page loaded), refreshes
 * the ledger as answers land, and says how it went once it is over.
 */
export function useAiRun(runningId: string | null): AiRun {
  const router = useRouter();
  const [runId, setRunId] = useState(runningId);
  const [notice, setNotice] = useState<string | null>(null);
  const answered = useRef(-1);

  // A run started elsewhere (another tab) shows up on the next refresh.
  useEffect(() => {
    if (runningId) setRunId(runningId);
  }, [runningId]);

  useEffect(() => {
    if (!runId) return;
    let isCancelled = false;
    const check = async () => {
      const run = await readAiSuggestions(runId).catch(() => null);
      if (isCancelled) return;
      if (!run || run.isFinished) {
        setNotice(run ? runNotice(run) : FAILED);
        setRunId(null);
        answered.current = -1;
        router.refresh();
        return;
      }
      const progress = run.suggested + run.noFit;
      if (progress !== answered.current) {
        answered.current = progress;
        router.refresh();
      }
    };
    const timer = setInterval(check, POLL_MS);
    return () => {
      isCancelled = true;
      clearInterval(timer);
    };
  }, [runId, router]);

  const start = useCallback(
    async (batchId?: string) => {
      setNotice(null);
      const result = await startAiSuggestions({ batchId }).catch(() => null);
      if (!result) {
        setNotice(FAILED);
        return;
      }
      if (result.status === "started" || result.status === "running") {
        setRunId(result.runId);
      }
      setNotice(startNotice(result));
      router.refresh();
    },
    [router],
  );

  return { start, isRunning: runId !== null, notice };
}
