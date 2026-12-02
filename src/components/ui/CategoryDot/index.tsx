import styled from "styled-components";

// The coloured dot beside a category: its section's colour code (or the
// transfer colour), so a column of names reads by kind at a glance. It is
// decoration — the name and section are always written beside it.
export const CategoryDot = styled.span.attrs({ "aria-hidden": true })<{
  $color: string;
}>`
  display: inline-block;
  flex: none;
  width: 8px;
  height: 8px;
  border-radius: ${({ theme }) => theme.rounded.full};
  background: ${({ $color }) => $color};
  margin-right: ${({ theme }) => theme.spacing.sm};
  vertical-align: middle;
  align-self: center;
`;
