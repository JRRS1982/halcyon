import styled from "styled-components";
import { panelStyle } from "@/lib/panel";

// The Sheet is the bordered grid container. Rows inside it lay out with the
// same 6-column template, so amount columns align top-to-bottom across the
// entire sheet.
//
// Below the tablet breakpoint the amount columns no longer fit beside a usable
// category column, so the container becomes the horizontal scroller and rows
// hold their full width inside it (DESIGN.md → Responsive Strategy →
// Collapsing Strategy → Sheet). The category cell stays sticky-left; see
// SheetRow.styled. On a phone the panel runs edge to edge, so the sheet gets
// the page gutter back as well.
export const SheetContainer = styled.div`
  ${panelStyle({ isFlush: true, isFullBleedOnPhone: true })}

  @media (max-width: 991px) {
    overflow-x: auto;
    overflow-y: visible;
    -webkit-overflow-scrolling: touch;
  }
`;
