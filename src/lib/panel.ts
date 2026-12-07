import { css, keyframes } from "styled-components";

const easeIn = keyframes`
  from { opacity: 0.35; }
  to { opacity: 1; }
`;

const PHONE = "(max-width: 767px)";

export type PanelOptions = {
  /** Content runs to the panel's edges (the sheets, whose cells keep their own padding). */
  isFlush?: boolean;
  /**
   * On a phone, run edge to edge instead of sitting inside the page gutter:
   * no side edges, corners or shadow, a hairline top and bottom, and the
   * content kept on the page gutter. For panels holding wide content (the
   * ledger, the budget and balance sheets), which need every pixel of a
   * phone's width; every other panel stays raised.
   */
  isFullBleedOnPhone?: boolean;
};

/**
 * A page section raised off the page (DESIGN.md → Panels): the panel surface,
 * a soft edge and a very faint shadow, 12px corners, and figures in tabular
 * numbers so a column of them lines up. Rows inside take a wash under the
 * pointer, and the panel eases in on load unless the user has asked for less
 * motion.
 *
 * The ease-in is a fade only, with no rise: a transform, even mid-animation,
 * makes the panel the containing block of a popover positioned `fixed` inside
 * it, so a picker opened in the first moments lands in the wrong place.
 */
export const panelStyle = ({
  isFlush = false,
  isFullBleedOnPhone = false,
}: PanelOptions = {}) => css`
  ${({ theme }) => css`
    background: ${theme.colors.canvas};
    border: 1px solid ${theme.colors.panelBorder};
    border-radius: ${theme.rounded.lg};
    box-shadow: ${theme.shadow.panel};
    padding: ${isFlush ? 0 : "22px"};
    font-variant-numeric: tabular-nums;
    /* Lets a page grid shrink a panel to the screen; a wide chart pans inside it. */
    min-width: 0;
    animation: ${easeIn} 0.35s ease-out backwards;
    ${isFlush && "overflow: hidden;"}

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

    @media ${PHONE} {
      padding: ${isFlush ? 0 : "14px"};
    }

    ${
      isFullBleedOnPhone &&
      css`
      @media ${PHONE} {
        /* The page gutter, given back: the panel reaches the screen's edges
           and its content stays where the page's own content sits. A flush
           panel's cells pad themselves by sm, so it pads by the rest. */
        margin-left: -${theme.spacing.lg};
        margin-right: -${theme.spacing.lg};
        padding-left: ${isFlush ? `calc(${theme.spacing.lg} - ${theme.spacing.sm})` : theme.spacing.lg};
        padding-right: ${isFlush ? `calc(${theme.spacing.lg} - ${theme.spacing.sm})` : theme.spacing.lg};
        border-left: 0;
        border-right: 0;
        border-radius: 0;
        box-shadow: none;
      }
    `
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

/** The panel every page section sits on. */
export const panel = panelStyle();
