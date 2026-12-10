import { pickerLeft } from "@/components/sheet/MonthStepper/pickerLeft";

// If this is wrong, the month picker opens away from the month it belongs to,
// or runs off a phone's screen.
describe("pickerLeft", () => {
  it("sits under the month label when there is room", () => {
    expect(
      pickerLeft({
        stepperLeft: 400,
        labelLeft: 520,
        popoverWidth: 280,
        viewportWidth: 1440,
      }),
    ).toBe(120);
  });

  it("slides left just enough to clear the right edge of a 360px phone", () => {
    const left = pickerLeft({
      stepperLeft: 16,
      labelLeft: 137,
      popoverWidth: 280,
      viewportWidth: 360,
    });
    expect(16 + left + 280).toBe(360 - 16);
  });

  it("never passes the left edge when the popover is wider than the room", () => {
    expect(
      pickerLeft({
        stepperLeft: 16,
        labelLeft: 137,
        popoverWidth: 400,
        viewportWidth: 360,
      }),
    ).toBe(0);
  });
});
