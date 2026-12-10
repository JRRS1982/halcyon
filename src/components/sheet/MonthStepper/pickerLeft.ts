// The page gutter on a phone; the picker never comes closer to the screen edge.
const EDGE = 16;

type PickerPlacement = {
  /** Viewport x of the stepper, which the popover is positioned against. */
  stepperLeft: number;
  /** Viewport x of the month label the popover belongs under. */
  labelLeft: number;
  popoverWidth: number;
  viewportWidth: number;
};

/**
 * The popover's `left`, relative to the stepper: under the month label, slid
 * back left only as far as it takes to stay clear of the screen's right edge.
 */
export function pickerLeft({
  stepperLeft,
  labelLeft,
  popoverWidth,
  viewportWidth,
}: PickerPlacement): number {
  const underLabel = labelLeft - stepperLeft;
  const rightmost = viewportWidth - EDGE - popoverWidth - stepperLeft;
  const leftmost = EDGE - stepperLeft;
  return Math.max(leftmost, Math.min(underLabel, rightmost));
}
