// The two colour schemes, as raw values.
//
// Every styled component reads colours through `theme.colors`, which resolves
// to CSS custom properties (see theme.ts) rather than to hex. The actual values
// live here, and the mode is chosen by CSS — which is what lets the server
// decide the scheme and the page paint correctly on the very first frame,
// rather than flashing white and correcting itself after hydration.
//
// Keep in lockstep with /DESIGN.md; if a value here drifts from the doc, the
// doc wins and this file is wrong.

export type ColorToken =
  | "primary"
  | "onPrimary"
  | "ink"
  | "inkSoft"
  | "body"
  | "bodyMuted"
  | "dim"
  | "hairline"
  | "hairlineStrong"
  // The ground every panel sits on: a shade deeper than the panels, so a
  // section lifts off it rather than being ruled off it.
  | "page"
  | "canvas"
  | "canvasSoft"
  // The masthead's fill: one level above the panels in dark, where a shadow
  // barely shows, so page < panel < bar reads as three steps.
  | "bar"
  // A panel's edge, and the wash a row takes under the pointer.
  | "panelBorder"
  | "rowHover"
  // The empty part of a budget row's progress bar.
  | "track"
  // The fill of a surface floating over the page: the category picker.
  | "overlay"
  | "field"
  | "fieldBorder"
  | "band"
  | "bandSoft"
  | "onBand"
  | "bodyOnBand"
  | "hairlineBand"
  | "positive"
  | "positiveSoft"
  | "negativeSoft"
  | "negative"
  | "focus"
  | "hover"
  | "accent"
  // Chart-only hues. Series colours are graphics rather than text, so they
  // answer to WCAG's 3:1 non-text rule against the surface they sit on.
  | "chartRate"
  | "chartBudget"
  // The plan's categorical slots — one per asset wrapper. Series colours are
  // graphics, so they answer to the 3:1 non-text rule, and as a *set* they also
  // have to stay apart from one another under colour-vision deficiency. Both
  // schemes are checked by the dataviz palette validator; see the note on
  // planChartPalette below.
  | "chartCash"
  | "chartIsa"
  | "chartGia"
  | "chartProperty"
  | "chartOtherAsset"
  | "chartPension"
  | "chartDbPension"
  | "chartDebt"
  // One colour per spending section (Fixed / Variable / Discretionary), used
  // wherever that section appears: its budget heading, its share bars, its
  // dashboard chart. Graphics, so 3:1 against the page.
  | "sectionFixed"
  | "sectionVariable"
  | "sectionDiscretionary"
  // A transfer between the user's own accounts: the dot beside it in the
  // ledger and on the budget sheet. Neither spending nor income, so it takes
  // none of their hues.
  | "transfer";

export type Palette = Record<ColorToken, string>;

/**
 * `band` is the sheet's full-width section strip (Income, Expenses) and the
 * marketing page's dark bands. It is named for its job rather than its colour
 * because it inverts: on a white page the band is near-black, and on a dark
 * page it is a *lighter* surface than the page. Calling it `canvasDark` — as
 * it used to be — would be a lie in half the app.
 */
export const lightPalette: Palette = {
  // The one main-action colour: the claret accent, so a page's call to action
  // and the place it asks you to look are the same colour. It used to be
  // oxford blue, with Import statement in green beside it — three colours of
  // button on one page, none of them meaning more than the others.
  primary: "#8E1B3D",
  onPrimary: "#FFFFFF",
  ink: "#26211E",
  inkSoft: "#38302B",
  body: "#4D443E",
  // bodyMuted and dim carry real text — muted labels, £0 amounts, chart axis
  // ticks — at 11-13px, so both clear 4.5:1 against canvas *and* canvasSoft.
  bodyMuted: "#5E544C",
  dim: "#62574F",
  hairline: "#F0DFD0",
  hairlineStrong: "#D8BBA2",
  page: "#F2DECB",
  canvas: "#FFF8F2",
  canvasSoft: "#FBF0E6",
  bar: "#FFF8F2",
  panelBorder: "#E8CDB7",
  rowHover: "#FCEFE4",
  track: "#F0DFD0",
  // Brighter than the panels: in light the shadow is what lifts it.
  overlay: "#FFFFFF",
  // Form fields: a slip of brighter paper, edged firmly enough (3:1, WCAG
  // 1.4.11) that a field reads as something to write in, not part of the page.
  field: "#FFFFFF",
  fieldBorder: "#937C6B",
  band: "#EED3BD",
  bandSoft: "#F6E1CF",
  onBand: "#26211E",
  bodyOnBand: "#4D443E",
  hairlineBand: "#D8BBA2",
  // Sign colours double as text on amount cells, so they answer to the same
  // 4.5:1 floor.
  positive: "#0B6A4C",
  // The flash on a ledger row just recategorised: a wash of the sign green
  // that every text token still clears 4.5:1 on.
  positiveSoft: "#D9EFE4",
  negative: "#A3271F",
  // The red twin of positiveSoft: the wash behind a brief note that says
  // where the month ran over.
  negativeSoft: "#F8DEDA",
  focus: "#1B4E8A",
  // The fill of the control under the pointer. Cool where every surface is
  // warm, so a hovered button can never turn the colour of what it sits on —
  // which is what the paper tints did on a drawer footer or a hovered row.
  hover: "#DCE8F5",
  // The single highlight accent. Used sparingly — period dates in eyebrows,
  // selected rows, anything the user should locate at a glance.
  accent: "#8E1B3D",
  chartRate: "#B4530A",
  // The budget reference line. Was #9CA3AF, which came to 2.54:1 on white and
  // failed the 3:1 non-text rule — the line a user is meant to compare against
  // was the faintest thing on the chart.
  chartBudget: "#776C63",
  chartCash: "#1C8C99",
  chartIsa: "#1E8A57",
  chartGia: "#7C3AED",
  chartProperty: "#B87414",
  chartOtherAsset: "#C2417A",
  chartPension: "#3B5BCC",
  chartDbPension: "#C2410C",
  chartDebt: "#B3261E",
  sectionFixed: "#1B4E8A",
  sectionVariable: "#B4530A",
  sectionDiscretionary: "#8E1B3D",
  transfer: "#6B5B95",
};

/**
 * Not an inversion of the light palette — an inverted neutral ramp with its own
 * steps, chosen against the dark surfaces and checked with the same 4.5:1 rule
 * (see contrast.test.ts, which asserts every text token against all three dark
 * surfaces).
 *
 * Surfaces get *lighter* as they rise: page → canvas (the panels) → bar and
 * overlay (the masthead, popovers), and inside a panel canvas → canvasSoft
 * (header, subtotal and group rows) → band (section strips). That preserves the light mode's
 * reading — a band separates groups of rows — by flipping which direction
 * counts as raised, rather than by keeping the band literally dark, which on a
 * dark page would separate nothing.
 *
 * The sign hues stay recognisably the same green and red, lightened until they
 * clear the floor: a colour tuned for white text-on-paper goes muddy on a dark
 * surface.
 */
export const darkPalette: Palette = {
  // The accent, as in light: a light pink fill with a page-dark label.
  primary: "#E59AAB",
  onPrimary: "#1C1815",
  ink: "#F7EEE6",
  inkSoft: "#EADFD5",
  body: "#D3C5B8",
  bodyMuted: "#B8A99B",
  dim: "#AE9F91",
  hairline: "#2E2621",
  hairlineStrong: "#4A3F37",
  page: "#110E0C",
  canvas: "#1F1A16",
  canvasSoft: "#27211C",
  bar: "#2A241F",
  panelBorder: "#2F2822",
  rowHover: "#29231E",
  track: "#362E28",
  // A step above the panels, since a shadow barely shows on a dark one.
  overlay: "#2F2823",
  field: "#2A231E",
  fieldBorder: "#837262",
  band: "#352C26",
  bandSoft: "#27211D",
  onBand: "#FFFFFF",
  bodyOnBand: "#D3C5B8",
  hairlineBand: "#4A3F37",
  positive: "#5FC79C",
  positiveSoft: "#1E3329",
  negative: "#F38E80",
  negativeSoft: "#3A2321",
  // Light, so the ring reads against a dark page — the mirror of the light
  // mode's near-black ring on white.
  focus: "#F7EEE6",
  hover: "#22364E",
  accent: "#E59AAB",
  chartRate: "#E9A23B",
  chartBudget: "#8C8177",
  chartCash: "#43B9C6",
  chartIsa: "#4CC38A",
  chartGia: "#9B7BE0",
  chartProperty: "#E2A64B",
  chartOtherAsset: "#E47BA6",
  chartPension: "#7F97F2",
  chartDbPension: "#D96A45",
  chartDebt: "#F0725F",
  sectionFixed: "#7FA9E6",
  sectionVariable: "#E39A4F",
  sectionDiscretionary: "#E58AA6",
  transfer: "#A99BD6",
};

/**
 * The two shadows, per scheme: a panel resting on the page, and a popover
 * (tooltip, drawer) floating over it. In dark a shadow barely shows, so the
 * panel's carries a faint top highlight as well, and the surfaces' own steps
 * (page < canvas < overlay) do most of the lifting.
 */
export type ShadowToken = "panel" | "pop";

export const lightShadows: Record<ShadowToken, string> = {
  panel: "0 1px 2px rgba(90, 55, 30, 0.06), 0 10px 26px rgba(90, 55, 30, 0.08)",
  pop: "0 8px 28px rgba(60, 35, 20, 0.18)",
};

export const darkShadows: Record<ShadowToken, string> = {
  panel: "0 1px 0 rgba(255, 255, 255, 0.03), 0 14px 32px rgba(0, 0, 0, 0.5)",
  pop: "0 12px 34px rgba(0, 0, 0, 0.6)",
};

export const cssVariableName = (token: string) => `--c-${token}`;
export const shadowVariableName = (token: string) => `--shadow-${token}`;

/** Renders a palette, and its scheme's shadows, as the body of a CSS rule. */
export const paletteToCss = (
  palette: Palette,
  shadows: Record<ShadowToken, string>,
): string =>
  [
    ...Object.entries(palette).map(
      ([token, value]) => `  ${cssVariableName(token)}: ${value};`,
    ),
    ...Object.entries(shadows).map(
      ([token, value]) => `  ${shadowVariableName(token)}: ${value};`,
    ),
  ].join("\n");

/**
 * Why these seven, and what they do not achieve.
 *
 * The previous set had two slots (DB pension, Other) sitting below the chroma
 * floor — they read as grey, which in this app means "no data" — and two
 * (Cash, Other) below 3:1 against the page, so the faintest series was the one
 * a user was least likely to recognise. Both schemes now clear the lightness
 * band, the chroma floor, 3:1 contrast, and adjacent-pair separation under
 * simulated protanopia, deuteranopia and tritanopia.
 *
 * What they do not achieve is all-pairs separation. Seven hues cannot be made
 * mutually distinguishable under CVD at a lightness that also clears 3:1 on the
 * page: blue↔violet and amber↔vermillion collide whichever way the set is
 * chosen, and the validator fails an all-pairs check on as few as four hues
 * containing both a green and an amber. The remedy is not a better palette —
 * it is a second channel (texture or dash, as BalanceTrendChart already uses to
 * tell its categories apart) or fewer simultaneous series. That is a change to
 * the charts rather than to these values, and is deliberately left alone here.
 */
