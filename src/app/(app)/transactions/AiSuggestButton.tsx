"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import styled from "styled-components";
import { Button } from "@/components/ui/Button";
import { aiNotice, suggestInRounds } from "@/lib/transactions/aiNotice";
import { suggestCategoriesWithAi } from "./aiActions";

const Status = styled.span`
  font-size: 13px;
  color: ${({ theme }) => theme.colors.bodyMuted};
`;

/**
 * The ledger's Suggest categories: asks the AI about the rows still waiting
 * for a category, a few rounds a click (ADR-005), and says what happened.
 */
export function AiSuggestButton() {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [notice, setNotice] = useState<string | null>(null);

  const onClick = () =>
    startTransition(async () => {
      setNotice(null);
      try {
        const outcome = await suggestInRounds((skip) =>
          suggestCategoriesWithAi({ skip }),
        );
        setNotice(aiNotice(outcome));
        router.refresh();
      } catch {
        setNotice(aiNotice({ status: "failed", suggested: 0, fromMemory: 0 }));
      }
    });

  return (
    <>
      <Button
        type="button"
        variant="outline"
        aria-disabled={isPending}
        onClick={isPending ? undefined : onClick}
      >
        {isPending ? "Suggesting…" : "Suggest categories"}
      </Button>
      <Status role="status">{notice}</Status>
    </>
  );
}
