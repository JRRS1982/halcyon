// Offset pagination for the transactions ledger. The page number lives in the
// URL with the rest of the ledger's query (ledgerUrl.ts). Pure helpers only.

export const PAGE_SIZE = 50;

// The possible-transfers view pages by pair, two rows each, so a page holds as
// many rows as the ordinary ledger and a pair is never split across pages.
export const PAIRS_PER_PAGE = PAGE_SIZE / 2;

export function pageCount(total: number, size = PAGE_SIZE): number {
  return Math.max(1, Math.ceil(total / size));
}

export type PageWindowItem = number | "gap";

// The page numbers to render: first and last always, current ±1, with "gap"
// markers where runs are collapsed. Short ranges render in full.
export function pageWindow(
  current: number,
  totalPages: number,
): PageWindowItem[] {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }

  const wanted = new Set<number>([
    1,
    totalPages,
    current - 1,
    current,
    current + 1,
  ]);
  const pages = Array.from(wanted)
    .filter((n) => n >= 1 && n <= totalPages)
    .sort((a, b) => a - b);

  const out: PageWindowItem[] = [];
  let prev = 0;
  for (const n of pages) {
    // A gap of exactly one page is rendered as the page itself, not "…".
    if (n - prev === 2) out.push(n - 1);
    else if (n - prev > 2) out.push("gap");
    out.push(n);
    prev = n;
  }
  return out;
}
