// If this is wrong, a phone user's on-screen keyboard covers the category
// list they are searching.
import { keyboardInset } from "@/app/(app)/transactions/PickerPanel";

describe("keyboardInset", () => {
  test("is the height the keyboard takes from the foot of the window", () => {
    expect(keyboardInset(844, { height: 508, offsetTop: 0 })).toBe(336);
  });

  test("allows for the visual viewport having scrolled down the page", () => {
    expect(keyboardInset(844, { height: 508, offsetTop: 100 })).toBe(236);
  });

  test("is nothing with no keyboard, or no visual viewport to read", () => {
    expect(keyboardInset(844, { height: 844, offsetTop: 0 })).toBe(0);
    expect(keyboardInset(844, null)).toBe(0);
  });
});
