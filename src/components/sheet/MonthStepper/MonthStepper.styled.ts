import styled, { css } from "styled-components";
import { appear } from "@/lib/motion";
import { hoverFill } from "@/lib/pointer";
import { ToolbarTool } from "../Toolbar/Toolbar.styled";

const PHONE = "(max-width: 767px)";

// Positions the picker popover against the whole stepper.
export const StepperWrapper = styled.div`
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: ${({ theme }) => theme.spacing.xs};
`;

// On a phone the toolbar stretches every control to an equal share, which left
// the stepper about 3px wider than a 360px screen. The arrows hold at the 44px
// touch minimum instead and the month label takes the rest. Doubled `&&` so
// this outranks the toolbar group's `> div > button` stretch.
export const StepArrow = styled(ToolbarTool)`
  @media ${PHONE} {
    && {
      flex: 0 0 44px;
      padding: 0;
    }
  }
`;

export const TodayButton = styled(ToolbarTool)`
  @media ${PHONE} {
    && {
      flex: 0 0 auto;
    }
  }
`;

// Sized to the longest month label so the arrows either side don't shift as
// the user steps between months. 16ch covers "September 2026 ▾"; 26px covers
// the chip's horizontal padding (2 × 12px) and borders. On a phone the label
// fills what the other three leave, so it needs no floor of its own.
export const PeriodLabel = styled(ToolbarTool)`
  min-width: calc(16ch + 26px);

  @media ${PHONE} {
    && {
      flex: 1 1 auto;
      min-width: 0;
      padding: 0 ${({ theme }) => theme.spacing.sm};
    }
  }
`;

export const PickerPopover = styled.div`
  ${appear}
  ${({ theme }) => css`
    position: absolute;
    top: calc(100% + ${theme.spacing.xs});
    left: 0;
    z-index: 10;
    background: ${theme.colors.canvas};
    border: 1px solid ${theme.colors.hairline};
    border-radius: ${theme.rounded.sm};
    box-shadow: rgba(15, 17, 22, 0.08) 0px 4px 12px 0px;
    padding: ${theme.spacing.md};
    min-width: 280px;
  `}
`;

export const PickerHeader = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: ${({ theme }) => theme.spacing.sm};
  padding-bottom: ${({ theme }) => theme.spacing.sm};
  border-bottom: 1px solid ${({ theme }) => theme.colors.hairline};
  margin-bottom: ${({ theme }) => theme.spacing.sm};
`;

export const PickerYearLabel = styled.span`
  ${({ theme }) => css`
    font-family: ${theme.typography.bodyMdStrong.family};
    font-size: ${theme.typography.bodyMdStrong.size};
    font-weight: ${theme.typography.bodyMdStrong.weight};
    color: ${theme.colors.ink};
    font-variant-numeric: tabular-nums;
  `}
`;

export const PickerYearButton = styled.button`
  ${({ theme }) => css`
    background: ${theme.colors.canvas};
    border: 1px solid ${theme.colors.fieldBorder};
    border-radius: ${theme.rounded.sm};
    width: 24px;
    height: 24px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    color: ${theme.colors.ink};
    font-size: 11px;

    &:hover {
      border-color: ${theme.colors.ink};
    }

    ${hoverFill}
  `}
`;

export const PickerGrid = styled.div`
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: ${({ theme }) => theme.spacing.xs};
`;

export const PickerMonth = styled.button<{ $current?: boolean }>`
  ${({ theme, $current }) => css`
    background: ${$current ? theme.colors.primary : theme.colors.canvas};
    color: ${$current ? theme.colors.onPrimary : theme.colors.ink};
    border: 1px solid ${$current ? theme.colors.primary : theme.colors.fieldBorder};
    border-radius: ${theme.rounded.sm};
    font-family: ${theme.typography.bodyMd.family};
    font-size: ${theme.typography.bodyMd.size};
    padding: ${theme.spacing.sm} 0;
    cursor: pointer;
    transition: border-color 100ms;

    &:hover:not(:disabled) {
      border-color: ${theme.colors.ink};
    }

    ${$current ? "" : hoverFill}
  `}
`;
