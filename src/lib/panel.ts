import { css, keyframes } from "styled-components";

const easeIn = keyframes`
  from { opacity: 0.35; transform: translateY(6px); }
  to { opacity: 1; transform: none; }
`;

/**
 * A page section raised off the page (DESIGN.md → Panels): the panel surface,
 * a soft edge and shadow, 12px corners, and figures in tabular numbers so a
 * column of them lines up. Rows inside take a wash under the pointer, and the
 * panel eases in on load unless the user has asked for less motion.
 *
 * The animation fills backwards only, so once it ends the panel carries no
 * transform: a transformed ancestor would become the containing block of a
 * popover positioned `fixed` inside it.
 */
export const panel = css`
  ${({ theme }) => css`
    background: ${theme.colors.canvas};
    border: 1px solid ${theme.colors.panelBorder};
    border-radius: ${theme.rounded.lg};
    box-shadow: ${theme.shadow.panel};
    padding: 22px;
    font-variant-numeric: tabular-nums;
    /* Lets a page grid shrink a panel to the screen; a wide chart pans inside it. */
    min-width: 0;
    animation: ${easeIn} 0.35s ease-out backwards;

    /* Zero specificity, so a child's own floor (the timeline's 480px) still wins. */
    :where(&) > * {
      min-width: 0;
    }

    & [role="row"],
    & tbody tr {
      transition: background-color 0.15s;
    }
    & [role="row"]:not(:has([role="columnheader"])):hover > *,
    & tbody tr:hover > td {
      background-color: ${theme.colors.rowHover};
    }

    @media (max-width: 767px) {
      padding: 14px;
    }

    @media (prefers-reduced-motion: reduce) {
      animation: none;

      & [role="row"],
      & tbody tr {
        transition: none;
      }
    }
  `}
`;

/**
 * A panel whose content runs to its edges — the budget and balance sheets,
 * whose own cells keep their row rules. Only its outer edge is a panel.
 */
export const flushPanel = css`
  ${panel}
  padding: 0;
  overflow: hidden;

  @media (max-width: 767px) {
    padding: 0;
  }
`;
