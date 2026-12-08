import styled, { css } from "styled-components";
import { hoverFill, hoverInk } from "@/lib/pointer";

export type ButtonVariant = "primary" | "outline" | "destructive" | "text";

const variantStyles = {
  primary: css`
    background: ${({ theme }) => theme.colors.primary};
    color: ${({ theme }) => theme.colors.onPrimary};
    border: 1px solid ${({ theme }) => theme.colors.primary};

    &:hover:not(:disabled) {
      opacity: 0.85;
    }
  `,
  // Edged like a field rather than in ink, so the page's one filled primary
  // is the loudest button on it; the edge still clears 3:1.
  outline: css`
    background: ${({ theme }) => theme.colors.canvasSoft};
    color: ${({ theme }) => theme.colors.ink};
    border: 1px solid ${({ theme }) => theme.colors.fieldBorder};

    ${hoverFill}
  `,
  // Edged in the warning colour at rest: with a hairline it read as a
  // disabled button sitting beside the live Cancel.
  destructive: css`
    background: ${({ theme }) => theme.colors.canvasSoft};
    color: ${({ theme }) => theme.colors.negative};
    border: 1px solid ${({ theme }) => theme.colors.negative};

    ${hoverFill}
  `,
  // Words only, for a lesser action set beside boxed ones. The edge and the
  // vertical padding stay, so it sits the same height as the buttons beside
  // it; with no box to pad, its words start where it starts.
  text: css`
    padding-left: 0;
    padding-right: 0;
    background: transparent;
    color: ${({ theme }) => theme.colors.body};
    border: 1px solid transparent;
    text-decoration: underline;
    text-underline-offset: 3px;

    ${hoverInk}
  `,
};

export const StyledButton = styled.button<{ $variant: ButtonVariant }>`
  ${({ theme }) => css`
    font-family: ${theme.typography.bodyMdStrong.family};
    font-size: 14px;
    font-weight: 600;
    line-height: 1.15;

    border-radius: ${theme.rounded.sm};
    padding: ${theme.spacing.sm} ${theme.spacing.lg};
    /* A button label never wraps — wrapping changes the button's height when
       flex containers squeeze it (e.g. the nav bar on narrow screens). */
    white-space: nowrap;
    cursor: pointer;
    transition: opacity 100ms, border-color 100ms;
  `}

  &:disabled {
    cursor: not-allowed;
    opacity: 0.5;
  }

  ${({ $variant }) => variantStyles[$variant]}
`;
