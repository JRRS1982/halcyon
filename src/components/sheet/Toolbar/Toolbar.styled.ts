import styled, { css } from "styled-components";
import { panelStyle } from "@/lib/panel";
import { hoverFill } from "@/lib/pointer";
import { SheetContainer } from "../Sheet/Sheet.styled";

// The toolbar sits on its sheet: one panel in two parts, the seam between them
// left open. Like the sheet, it runs edge to edge on a phone.
export const ToolbarWrapper = styled.div`
  ${panelStyle({ isFullBleedOnPhone: true })}
  ${({ theme }) => css`
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: ${theme.spacing.sm};

    &:has(+ ${SheetContainer}) {
      border-bottom: 0;
      border-bottom-left-radius: 0;
      border-bottom-right-radius: 0;
      padding-bottom: ${theme.spacing.sm};
    }

    & + ${SheetContainer} {
      border-top: 0;
      border-top-left-radius: 0;
      border-top-right-radius: 0;
      animation-delay: 0s;
    }
  `}
`;

// $rowScoped marks a group of tools that act on the focused row (delete,
// move, section pickers). On a phone those leave the resting toolbar and
// appear only while a row is focused ($engaged) — a permanently visible
// disabled button spends a whole toolbar row saying nothing. Desktop keeps
// every group visible.
export const ToolbarGroup = styled.div<{
  $rowScoped?: boolean;
  $engaged?: boolean;
}>`
  ${({ theme, $rowScoped, $engaged }) => css`
    display: flex;
    flex-wrap: wrap;
    gap: ${theme.spacing.xs};
    padding-right: ${theme.spacing.md};

    /* On a phone each resting group becomes one full-width row of evenly
       stretched controls — ragged flex-wrap (and the group dividers) read as
       clutter. Row-scoped groups instead pack together onto shared rows, so
       focusing a row costs as little sheet height as possible. */
    @media (max-width: 767px) {
      padding-right: 0;
      border-right: none;
      ${
        $rowScoped
          ? css`
            ${$engaged ? "" : "display: none;"}
            flex: 1 1 auto;
          `
          : "width: 100%;"
      }

      & > * {
        flex: 1;
      }

      /* Popover-anchor wrappers pass the stretch through to their button. */
      & > div {
        display: flex;
      }
      & > div > button {
        flex: 1;
      }
    }
  `}
`;

export const ToolbarSpacer = styled.span`
  flex: 1;
`;

// $danger marks the one control in a toolbar that destroys work. It stays a
// quiet outline button at rest — a row of red would be shouting, and the
// button spends most of its life disabled — and only commits to the colour on
// hover, at the moment the pointer is on it and the warning is still useful.
export const ToolbarTool = styled.button<{
  $active?: boolean;
  $danger?: boolean;
}>`
  ${({ theme, $active, $danger }) => css`
    height: 34px;
    padding: 0 ${theme.spacing.md};
    background: ${$active ? theme.colors.primary : theme.colors.canvasSoft};
    color: ${$active ? theme.colors.onPrimary : theme.colors.ink};
    border: 1px solid ${$active ? theme.colors.primary : theme.colors.fieldBorder};
    border-radius: ${theme.rounded.sm};
    font-family: ${theme.typography.bodyMdStrong.family};
    font-size: 14px;
    font-weight: 600;
    line-height: 1;
    white-space: nowrap;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    justify-content: center;

    /* Toolbar chips sit at 34px on a phone — shorter than the general ≥44px
       button rule (DESIGN.md → Buttons) because each control stretches to a
       full-width row share, so the horizontal hit area does the work. */
    @media (max-width: 767px) {
      height: 34px;
    }

    &:hover:not(:disabled),
    &:focus-visible:not(:disabled) {
      border-color: ${
        $active
          ? theme.colors.primary
          : $danger
            ? theme.colors.negative
            : theme.colors.ink
      };
      color: ${
        $active
          ? theme.colors.onPrimary
          : $danger
            ? theme.colors.negative
            : theme.colors.ink
      };
    }

    ${$active ? "" : hoverFill}

    &:disabled {
      opacity: 0.5;
      cursor: not-allowed;
    }
  `}
`;

// Toolbar <select> (category/section pickers). Same chrome and heights as
// ToolbarTool so a select never reads shorter than the buttons beside it.
export const ToolbarSelect = styled.select`
  ${({ theme }) => css`
    height: 34px;
    padding: 0 ${theme.spacing.sm};
    border: 1px solid ${theme.colors.fieldBorder};
    border-radius: ${theme.rounded.sm};
    background: ${theme.colors.canvasSoft};
    color: ${theme.colors.ink};
    font-family: ${theme.typography.bodyMdStrong.family};
    font-size: 14px;
    font-weight: 600;
    cursor: pointer;

    @media (max-width: 767px) {
      height: 34px;
    }
  `}
`;

// Period chip ("June 2026 ▾") sized to the longest month label so the
// prev/next arrows don't shift as the user navigates between months.
// 16ch covers "September 2026 ▾"; 26px covers the chip's
// horizontal padding (2 × 12px) and borders.
export const ToolbarPeriodLabel = styled(ToolbarTool)`
  min-width: calc(16ch + 26px);
`;
