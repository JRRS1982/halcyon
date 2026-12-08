"use client";

import {
  Skeleton,
  SkeletonHeader,
  SkeletonPage,
  SkeletonPanelStack,
  SkeletonSheet,
} from "@/components/ui/Skeleton";

// The page's actions in the header, ledger below — the ledger page runs four queries in
// parallel (accounts, categories, the page of rows, the uncategorised count).
export default function TransactionsLoading() {
  return (
    <SkeletonPage label="your transactions" maxWidth="1240px">
      <SkeletonHeader actions={<Skeleton width={300} height={30} />} />
      <SkeletonPanelStack>
        <SkeletonSheet rows={10} />
      </SkeletonPanelStack>
    </SkeletonPage>
  );
}
