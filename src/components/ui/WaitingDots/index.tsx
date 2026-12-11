"use client";

import styled, { css, keyframes } from "styled-components";
import { visuallyHidden } from "@/lib/visuallyHidden";

// Three dots that pulse in turn, for a value on its way into a field. Sized in
// em and kept to one line's height, so swapping them for the value moves
// nothing. The same slow pulse as Skeleton, the one animation DESIGN.md
// allows, and static for reduced-motion users.
const pulse = keyframes`
  0%, 80%, 100% { opacity: 0.25; }
  40% { opacity: 1; }
`;

const Dots = styled.span`
  display: inline-flex;
  gap: 0.25em;
  align-items: center;
  height: 1em;
  vertical-align: middle;
`;

const Dot = styled.span<{ $delay: number }>`
  ${({ theme, $delay }) => css`
    width: 0.35em;
    height: 0.35em;
    border-radius: 50%;
    background: ${theme.colors.bodyMuted};
    animation: ${pulse} 1.2s ease-in-out ${$delay}s infinite;

    @media (prefers-reduced-motion: reduce) {
      animation: none;
      opacity: 0.6;
    }
  `}
`;

const Hidden = styled.span`
  ${visuallyHidden}
`;

/** Three pulsing dots, read out to screen readers as `label`. */
export function WaitingDots({ label }: { label: string }) {
  return (
    <Dots>
      <Dot $delay={0} aria-hidden />
      <Dot $delay={0.2} aria-hidden />
      <Dot $delay={0.4} aria-hidden />
      <Hidden>{label}</Hidden>
    </Dots>
  );
}
