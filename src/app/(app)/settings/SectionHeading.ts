import styled from "styled-components";
import { panel } from "@/lib/panel";

// Shared section heading for the Settings page (Format, Transactions,
// Categories): the display section head, distinct from the small field labels.
export const SectionHeading = styled.h2`
  margin: ${({ theme }) => theme.spacing["3xl"]} 0
    ${({ theme }) => theme.spacing.lg};
  font-family: ${({ theme }) => theme.typography.displayLg.family};
  letter-spacing: ${({ theme }) => theme.typography.displayLg.letterSpacing};
  font-size: ${({ theme }) => theme.typography.displayLg.size};
  font-weight: ${({ theme }) => theme.typography.displayLg.weight};
  line-height: ${({ theme }) => theme.typography.displayLg.lineHeight};
  color: ${({ theme }) => theme.colors.ink};
`;

// One settings section (heading + its fields) on its own raised panel, so the
// page's sections read as distinct blocks rather than one continuous scroll,
// as the plan and dashboard sections do.
export const SettingsCard = styled.div`
  ${panel}
  margin-top: ${({ theme }) => theme.spacing.xl};

  /* The heading opens the section, so the flow margin that separates it from a
     previous sibling has no work to do here. */
  & > ${SectionHeading}:first-child {
    margin-top: 0;
  }
`;
