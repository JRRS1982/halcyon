// docs/AccessibilityStandards.md commits the app to a 4.5:1 minimum for normal
// text. Nothing enforced it, and three tokens had quietly drifted under.
//
// Contrast is easy to break by eye ("that grey looks a bit dark, lighten it")
// and the failure is invisible to everyone who isn't affected by it, so the
// ratios are asserted rather than trusted. Both schemes are checked: a dark
// palette is a second set of colours with the same obligations, not a filter
// applied to the first.
//
// Reads the palettes directly, not `theme.colors` — those resolve to
// `var(--c-…)` at runtime so the browser can switch schemes, and a CSS variable
// name has no luminance.
import { darkPalette, lightPalette, type Palette } from "@/lib/palette";

// WCAG 2.1 relative luminance. Channels are gamma-expanded, then weighted for
// the eye's sensitivity — which is why green moves the number far more than
// blue does.
const luminance = (hex: string): number => {
  const channels = [1, 3, 5].map((i) => {
    const srgb = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
    return srgb <= 0.03928 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
  });
  const [r, g, b] = channels as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

const contrast = (a: string, b: string): number => {
  const light = Math.max(luminance(a), luminance(b));
  const dark = Math.min(luminance(a), luminance(b));
  return (light + 0.05) / (dark + 0.05);
};

const AA_NORMAL_TEXT = 4.5;
// Borders and focus rings are non-text; WCAG asks 3:1 of anything that has to
// be perceivable as a boundary.
const AA_NON_TEXT = 3;

// Every token that renders as text, and every surface it can land on. `band`
// is included because the sheet's section strips and the marketing bands carry
// text too — and it is the tightest surface in the dark scheme.
const TEXT_TOKENS = [
  "ink",
  "inkSoft",
  "body",
  "bodyMuted",
  "dim",
  "accent",
  "positive",
  "negative",
] as const;

// `page` carries the page headers set straight on it, `bar` the masthead's
// links, and `rowHover` a whole row's text while the pointer is on it.
const SURFACES = [
  "page",
  "canvas",
  "canvasSoft",
  "bar",
  "rowHover",
  "overlay",
  "field",
] as const;

describe("colour contrast", () => {
  // Sanity check the maths against two ratios anyone can verify: black on
  // white is 21:1 exactly, and a colour against itself is 1:1.
  test("the ratio calculation is right", () => {
    expect(contrast("#000000", "#FFFFFF")).toBeCloseTo(21, 5);
    expect(contrast("#717171", "#717171")).toBeCloseTo(1, 5);
  });

  describe.each([
    ["light", lightPalette],
    ["dark", darkPalette],
  ] as const)("%s scheme", (_name, palette: Palette) => {
    test.each(TEXT_TOKENS)("%s clears 4.5:1 on every surface", (token) => {
      for (const surface of SURFACES) {
        expect(
          contrast(palette[token], palette[surface]),
        ).toBeGreaterThanOrEqual(AA_NORMAL_TEXT);
      }
    });

    test("text on the band clears 4.5:1", () => {
      expect(contrast(palette.onBand, palette.band)).toBeGreaterThanOrEqual(
        AA_NORMAL_TEXT,
      );
      expect(contrast(palette.bodyOnBand, palette.band)).toBeGreaterThanOrEqual(
        AA_NORMAL_TEXT,
      );
    });

    test("the primary button's label clears 4.5:1 on its fill", () => {
      expect(
        contrast(palette.onPrimary, palette.primary),
      ).toBeGreaterThanOrEqual(AA_NORMAL_TEXT);
    });

    // A switch that is on is filled green under a page-coloured knob. (Import
    // statement used to be filled green too; it is a primary button now.)
    test("page-coloured marks clear 4.5:1 on a green fill", () => {
      expect(contrast(palette.canvas, palette.positive)).toBeGreaterThanOrEqual(
        AA_NORMAL_TEXT,
      );
    });

    // The hover fill sits under whatever the control already shows: an outline
    // button's ink label, a destructive button's red one, the Filters button's
    // claret one, the muted count beside a category in the picker. A hover that dims its own label makes
    // the control harder to read at the moment it is being aimed at.
    test.each(["ink", "negative", "dim", "accent"] as const)(
      "%s clears 4.5:1 on the hover fill",
      (token) => {
        expect(contrast(palette[token], palette.hover)).toBeGreaterThanOrEqual(
          AA_NORMAL_TEXT,
        );
      },
    );

    // A ledger row just recategorised flashes this green under its own text:
    // the description, a money-in amount, the category picker's label. The
    // flash must never be the moment the row cannot be read.
    test.each(["ink", "positive", "body", "dim"] as const)(
      "%s clears 4.5:1 on the changed-row flash",
      (token) => {
        expect(
          contrast(palette[token], palette.positiveSoft),
        ).toBeGreaterThanOrEqual(AA_NORMAL_TEXT);
      },
    );

    // A ticked box under the pointer draws its pen tick on the hover fill.
    test("the tick box's mark is visible on the hover fill", () => {
      expect(contrast(palette.primary, palette.hover)).toBeGreaterThanOrEqual(
        AA_NON_TEXT,
      );
    });

    // Selected text (::selection in globals.css) sets page-coloured text on
    // the accent; a highlight that hides what it highlights is no use.
    test("page-coloured text clears 4.5:1 on an accent fill", () => {
      expect(contrast(palette.canvas, palette.accent)).toBeGreaterThanOrEqual(
        AA_NORMAL_TEXT,
      );
    });

    // The month in brief tints each note by what it says: red where the month
    // ran over, green where it saved, paper where it held. Every note sets its
    // body in ink and its lead-in in the accent, on whichever wash it gets.
    test.each(["negativeSoft", "positiveSoft", "canvasSoft"] as const)(
      "a brief note's text clears 4.5:1 on %s",
      (wash) => {
        for (const token of ["ink", "accent"] as const) {
          expect(
            contrast(palette[token], palette[wash]),
          ).toBeGreaterThanOrEqual(AA_NORMAL_TEXT);
        }
      },
    );

    // ...and the note's coloured edge has to show against the page beside it.
    test.each(["negative", "positive", "dim"] as const)(
      "a brief note's %s edge is visible on the page",
      (edge) => {
        expect(contrast(palette[edge], palette.canvas)).toBeGreaterThanOrEqual(
          AA_NON_TEXT,
        );
      },
    );

    // Section totals on the budget and balance sheets are set in the accent
    // on the section's own strip.
    test("the accent clears 4.5:1 on the band", () => {
      expect(contrast(palette.accent, palette.band)).toBeGreaterThanOrEqual(
        AA_NORMAL_TEXT,
      );
    });

    // The focus ring is the only thing telling a keyboard user where they are.
    test.each(SURFACES)("the focus ring is visible on %s", (surface) => {
      expect(contrast(palette.focus, palette[surface])).toBeGreaterThanOrEqual(
        AA_NON_TEXT,
      );
    });

    // A section's colour is how a user tells Fixed from Variable at a glance;
    // a bar that fades into the page tells them nothing.
    test.each([
      "sectionFixed",
      "sectionVariable",
      "sectionDiscretionary",
      "transfer",
    ] as const)("%s is visible on every surface", (token) => {
      for (const surface of SURFACES) {
        expect(
          contrast(palette[token], palette[surface]),
        ).toBeGreaterThanOrEqual(AA_NON_TEXT);
      }
    });

    // An income category's dot takes the plan's hue for that kind of income,
    // and sits on the page, a parent row's canvasSoft and the ledger picker's
    // field. Light chartCash is the thinnest, at 3.15:1 on canvasSoft.
    test.each([
      "chartIsa",
      "chartOtherAsset",
      "chartCash",
      "chartDbPension",
      "chartGia",
    ] as const)("the %s income dot is visible on every surface", (token) => {
      for (const surface of SURFACES) {
        expect(
          contrast(palette[token], palette[surface]),
        ).toBeGreaterThanOrEqual(AA_NON_TEXT);
      }
    });

    // A field the eye cannot find is a form nobody fills in: its edge has to
    // stand off both its own fill and every surface it is placed on.
    test.each(SURFACES)("a field's edge is visible on %s", (surface) => {
      expect(
        contrast(palette.fieldBorder, palette[surface]),
      ).toBeGreaterThanOrEqual(AA_NON_TEXT);
    });

    // The whole point of the band is that it separates itself from the page.
    // In dark mode it is lighter than the canvas rather than darker, and this
    // holds either way.
    test("the band is distinguishable from the canvas", () => {
      expect(contrast(palette.band, palette.canvas)).toBeGreaterThan(1.2);
    });

    // A budget row's progress bar fills in its section's colour over the
    // track; the fill is the graphic, so it answers to 3:1 against the track.
    test.each([
      "sectionFixed",
      "sectionVariable",
      "sectionDiscretionary",
      "chartIsa",
      "chartOtherAsset",
      "chartCash",
      "chartDbPension",
      "chartGia",
      "transfer",
      "accent",
    ] as const)("a %s progress fill is visible on its track", (token) => {
      expect(contrast(palette[token], palette.track)).toBeGreaterThanOrEqual(
        AA_NON_TEXT,
      );
    });

    // A plan life event hangs a small outlined pill on the chart: the pill's
    // edge takes the event's hue, and its label is small text in body.
    test("an event flag's label clears 4.5:1 on the chart panel", () => {
      expect(contrast(palette.body, palette.canvas)).toBeGreaterThanOrEqual(
        AA_NORMAL_TEXT,
      );
    });

    test.each(["positive", "chartProperty"] as const)(
      "a %s event flag's edge is visible on the chart panel",
      (token) => {
        expect(contrast(palette[token], palette.canvas)).toBeGreaterThanOrEqual(
          AA_NON_TEXT,
        );
      },
    );
  });

  // A dark scheme that reuses a light scheme's greys is the classic mistake —
  // they were chosen against white and go muddy on a dark surface.
  test("the two schemes are genuinely different sets of values", () => {
    const shared = TEXT_TOKENS.filter(
      (token) => lightPalette[token] === darkPalette[token],
    );
    expect(shared).toEqual([]);
  });
});
