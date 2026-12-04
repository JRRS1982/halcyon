// src/app/plan/PlanCard.tsx
"use client";

import styled from "styled-components";
import { panel } from "@/lib/panel";

// Shared section chrome for the chart and timeline panels: a raised panel,
// like every other plan panel. Identical padding on both is what makes
// PLOT_LEFT_INSET / PLOT_RIGHT_INSET line up between them.
export const PlanCard = styled.section`
  ${panel}
  display: grid;
  gap: ${({ theme }) => theme.spacing.md};
`;
