// Theme object — the runtime form of DESIGN.md's frontmatter tokens.
// Keep this file in lockstep with /DESIGN.md; if a token here ever drifts
// from the doc, the doc wins and this file is wrong.

import {
  type ColorToken,
  cssVariableName,
  type ShadowToken,
  shadowVariableName,
} from "./palette";

// One face, Libre Franklin, loaded by next/font in the root layout and reached
// through this variable. Headlines, section rows and the big figures set it
// heavy (800) and drawn in slightly; tables, controls and running text set it
// at 400 to 600.
const SANS =
  "var(--font-sans), system-ui, -apple-system, 'Segoe UI', Helvetica, Arial, sans-serif";
const DISPLAY_WEIGHT = 800;
const DISPLAY_TRACKING = "-0.02em";

// Colours resolve to CSS custom properties rather than to literal hex, so a
// single set of styled components serves both schemes and the browser does the
// switching. The values behind these live in palette.ts, and which set applies
// is decided by a `data-theme` attribute the server writes onto <html> — so the
// correct scheme is painted on the first frame instead of flashing white and
// correcting itself.
//
// Practical consequence: `theme.colors.canvas` is the string "var(--c-canvas)",
// not "#FFFFFF". Anything that needs a real value (contrast maths, a canvas
// element, a colour comparison) must import the palette directly.
const cssVar = (token: ColorToken) => `var(${cssVariableName(token)})`;
const shadowVar = (token: ShadowToken) => `var(${shadowVariableName(token)})`;

export const theme = {
  colors: {
    primary: cssVar("primary"),
    onPrimary: cssVar("onPrimary"),
    ink: cssVar("ink"),
    inkSoft: cssVar("inkSoft"),
    body: cssVar("body"),
    bodyMuted: cssVar("bodyMuted"),
    dim: cssVar("dim"),
    hairline: cssVar("hairline"),
    hairlineStrong: cssVar("hairlineStrong"),
    page: cssVar("page"),
    canvas: cssVar("canvas"),
    canvasSoft: cssVar("canvasSoft"),
    bar: cssVar("bar"),
    panelBorder: cssVar("panelBorder"),
    rowHover: cssVar("rowHover"),
    track: cssVar("track"),
    overlay: cssVar("overlay"),
    field: cssVar("field"),
    fieldBorder: cssVar("fieldBorder"),
    // The sheet's section strips and the marketing bands. Named for the job
    // because the colour inverts between schemes — see palette.ts.
    band: cssVar("band"),
    bandSoft: cssVar("bandSoft"),
    onBand: cssVar("onBand"),
    bodyOnBand: cssVar("bodyOnBand"),
    hairlineBand: cssVar("hairlineBand"),
    positive: cssVar("positive"),
    positiveSoft: cssVar("positiveSoft"),
    negative: cssVar("negative"),
    negativeSoft: cssVar("negativeSoft"),
    focus: cssVar("focus"),
    hover: cssVar("hover"),
    // The single highlight accent. Used sparingly — period dates in eyebrows,
    // selected rows, anything the user should locate at a glance.
    accent: cssVar("accent"),
    chartRate: cssVar("chartRate"),
    chartBudget: cssVar("chartBudget"),
    chartCash: cssVar("chartCash"),
    chartIsa: cssVar("chartIsa"),
    chartGia: cssVar("chartGia"),
    chartProperty: cssVar("chartProperty"),
    chartOtherAsset: cssVar("chartOtherAsset"),
    chartPension: cssVar("chartPension"),
    chartDbPension: cssVar("chartDbPension"),
    chartDebt: cssVar("chartDebt"),
    sectionFixed: cssVar("sectionFixed"),
    sectionVariable: cssVar("sectionVariable"),
    sectionDiscretionary: cssVar("sectionDiscretionary"),
    transfer: cssVar("transfer"),
  },

  // The type tokens. See DESIGN.md → Typography → Hierarchy for the scale.
  typography: {
    displayXl: {
      family: SANS,
      size: "32px",
      weight: DISPLAY_WEIGHT,
      lineHeight: 1.12,
      letterSpacing: DISPLAY_TRACKING,
    },
    displayLg: {
      family: SANS,
      size: "20px",
      weight: DISPLAY_WEIGHT,
      lineHeight: 1.25,
      letterSpacing: DISPLAY_TRACKING,
    },
    bodyMd: {
      family: SANS,
      size: "14px",
      weight: 400,
      lineHeight: 1.5,
      letterSpacing: "-0.003em",
    },
    bodyMdStrong: {
      family: SANS,
      size: "14px",
      weight: 500,
      lineHeight: 1.5,
      letterSpacing: "-0.003em",
    },
    amount: {
      family: SANS,
      size: "14px",
      weight: 400,
      lineHeight: 1.5,
      letterSpacing: "0",
    },
    amountStrong: {
      family: SANS,
      size: "14px",
      weight: 500,
      lineHeight: 1.5,
      letterSpacing: "0",
    },
    amountXl: {
      family: SANS,
      size: "20px",
      weight: DISPLAY_WEIGHT,
      lineHeight: 1.25,
      letterSpacing: DISPLAY_TRACKING,
    },
    // Buttons, toolbar tools, selects and table column heads: sentence case,
    // the one weight a control is set in everywhere.
    control: {
      family: SANS,
      size: "14px",
      weight: 600,
      lineHeight: 1.15,
      letterSpacing: "0",
    },
    kicker: {
      family: SANS,
      size: "12px",
      weight: 700,
      lineHeight: 1.2,
      letterSpacing: "0.04em",
      textTransform: "uppercase" as const,
    },
  },

  rounded: {
    none: "0px",
    sm: "2px",
    // A raised panel's corners.
    lg: "12px",
    full: "9999px",
  },

  shadow: {
    panel: shadowVar("panel"),
    pop: shadowVar("pop"),
  },

  spacing: {
    xxs: "2px",
    xs: "4px",
    sm: "8px",
    md: "12px",
    lg: "16px",
    xl: "20px",
    "2xl": "24px",
    "3xl": "32px",
    "4xl": "44px",
    "5xl": "48px",
    section: "80px",
  },
} as const;

export type Theme = typeof theme;
