"use client";

import styled from "styled-components";
import { Button } from "@/components/ui/Button";
import type { AiRun } from "./useAiRun";

const Status = styled.span`
  font-size: 13px;
  color: ${({ theme }) => theme.colors.bodyMuted};
`;

/**
 * The ledger's Suggest categories (ADR-005), and the line that says how the
 * latest run went, whether this button or an import started it. The button
 * waits while a run is going; the rows themselves show which are pending.
 */
export function AiSuggestButton({
  run,
  hasUncategorised,
}: {
  run: AiRun;
  hasUncategorised: boolean;
}) {
  const { start, isRunning, notice } = run;
  return (
    <>
      {(hasUncategorised || isRunning) && (
        <Button
          type="button"
          variant="outline"
          aria-disabled={isRunning}
          onClick={isRunning ? undefined : () => void start()}
        >
          {isRunning ? "Suggesting…" : "Suggest categories"}
        </Button>
      )}
      <Status role="status">{notice}</Status>
    </>
  );
}
