import styled from "styled-components";

// Reviewing transactions sits on its own panel (DESIGN.md → Panels), opened by
// the 20px display head; the ways to add them are the page's actions, beside
// the title. Before, the add controls and the ledger's filters ran on one
// after the other, and nothing said where one job ended and the next began.
export const SectionHead = styled.h2`
  margin: 0;
  padding-top: ${({ theme }) => theme.spacing.lg};
  font-family: ${({ theme }) => theme.typography.displayLg.family};
  letter-spacing: ${({ theme }) => theme.typography.displayLg.letterSpacing};
  font-size: ${({ theme }) => theme.typography.displayLg.size};
  font-weight: ${({ theme }) => theme.typography.displayLg.weight};
  line-height: ${({ theme }) => theme.typography.displayLg.lineHeight};
  color: ${({ theme }) => theme.colors.ink};
`;
