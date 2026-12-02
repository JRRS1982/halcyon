---
version: beta
name: Halcyon-design-system
description: Balanced Money's design language, "Market Pages". Your money is set like the markets page of a serious financial paper — warm salmon paper, near-black warm ink, an editorial serif for headlines, section rows and big figures, a sturdy grotesk for tables and controls. Every category is a quoted line with its budget, its actual, its distance from plan and its share of the month. Claret carries the one primary action and marks where to look, teal-green and muted red carry sign, and colour sits on the data rather than the chrome. Hairline and ink rules do the structural work; corners are near-square and nothing on the page floats.

# Type scale, as built (sizes in use across the signed-in app):
#   40 → the brief's left-over figure (serif)
#   32 → page headline, key figures (serif)        display-xl
#   26 → masthead wordmark (serif; 21 on a phone)
#   20 → section heads, sheet section rows, grand total (serif)   display-lg / amount-xl
#   17 → standfirst under the headline (sans)
#   16 → sheet subhead rows: Fixed, Variable, Discretionary (serif)
#   15 → nav links, brief notes (sans)
#   14 → body, cells, amounts, buttons and toolbar controls (sans)   body-md / amount / control
#   13 → table column heads, deltas, share-of-spend %, dense UI (sans)
#   12 → caps labels over figures (sans)            kicker
# Chart internals (axis ticks, legends, tooltips) run at 11–12px inside the chart
# surface and sit outside the scale.

colors:
  primary: "#8E1B3D"
  on-primary: "#FFFFFF"
  ink: "#26211E"
  ink-soft: "#38302B"
  body: "#4D443E"
  body-muted: "#5E544C"
  dim: "#62574F"
  hairline: "#E9D2BE"
  hairline-strong: "#D8BBA2"
  canvas: "#FCEEE2"
  canvas-soft: "#F6E1CF"
  overlay: "#FCEEE2"
  field: "#FFFAF5"
  field-border: "#937C6B"
  band: "#EED3BD"
  band-soft: "#F6E1CF"
  on-band: "#26211E"
  body-on-band: "#4D443E"
  hairline-band: "#D8BBA2"
  positive: "#0B6A4C"
  positive-soft: "#D9EFE4"
  negative: "#A3271F"
  negative-soft: "#F8DEDA"
  focus: "#1B4E8A"
  hover: "#DCE8F5"
  accent: "#8E1B3D"
  chart-rate: "#B4530A"
  chart-budget: "#776C63"
  chart-cash: "#1C8C99"
  chart-isa: "#1E8A57"
  chart-gia: "#7C3AED"
  chart-property: "#B87414"
  chart-other-asset: "#C2417A"
  chart-pension: "#3B5BCC"
  chart-db-pension: "#C2410C"
  chart-debt: "#B3261E"
  section-fixed: "#1B4E8A"
  section-variable: "#B4530A"
  section-discretionary: "#8E1B3D"
  transfer: "#6B5B95"

typography:
  display-xl:
    fontFamily: Source Serif 4, Georgia, Times New Roman, serif
    fontSize: 32px
    fontWeight: 700
    lineHeight: 1.12
    letterSpacing: -0.01em
  display-lg:
    fontFamily: Source Serif 4, Georgia, Times New Roman, serif
    fontSize: 20px
    fontWeight: 700
    lineHeight: 1.25
    letterSpacing: -0.005em
  body-md:
    fontFamily: Libre Franklin, system-ui, -apple-system, Segoe UI, Helvetica, Arial, sans-serif
    fontSize: 14px
    fontWeight: 400
    lineHeight: 1.5
    letterSpacing: -0.003em
  body-md-strong:
    fontFamily: Libre Franklin, system-ui, -apple-system, Segoe UI, Helvetica, Arial, sans-serif
    fontSize: 14px
    fontWeight: 500
    lineHeight: 1.5
    letterSpacing: -0.003em
  amount:
    fontFamily: Libre Franklin, system-ui, -apple-system, Segoe UI, Helvetica, Arial, sans-serif
    fontSize: 14px
    fontWeight: 400
    lineHeight: 1.5
    letterSpacing: 0
  amount-strong:
    fontFamily: Libre Franklin, system-ui, -apple-system, Segoe UI, Helvetica, Arial, sans-serif
    fontSize: 14px
    fontWeight: 500
    lineHeight: 1.5
    letterSpacing: 0
  amount-xl:
    fontFamily: Source Serif 4, Georgia, Times New Roman, serif
    fontSize: 20px
    fontWeight: 700
    lineHeight: 1.25
    letterSpacing: 0
  control:
    fontFamily: Libre Franklin, system-ui, -apple-system, Segoe UI, Helvetica, Arial, sans-serif
    fontSize: 14px
    fontWeight: 600
    lineHeight: 1.15
    letterSpacing: 0
  kicker:
    fontFamily: Libre Franklin, system-ui, -apple-system, Segoe UI, Helvetica, Arial, sans-serif
    fontSize: 12px
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: 0.04em
    textTransform: uppercase

rounded:
  none: 0px
  sm: 2px
  full: 9999px

spacing:
  xxs: 2px
  xs: 4px
  sm: 8px
  md: 12px
  lg: 16px
  xl: 20px
  2xl: 24px
  3xl: 32px
  4xl: 44px
  5xl: 48px
  section: 80px

components:
  masthead:
    description: "Two-tier nav. Serif wordmark and the account action on the top tier; a plain text link row beneath. Closed by a 1px ink rule."
    backgroundColor: "{colors.canvas}"
    textColor: "{colors.ink}"
    borderBottom: "1px solid {colors.ink}"
    padding: "{spacing.lg} {spacing.2xl} 0"

  nav-link:
    description: "A link in the masthead's lower tier. Active page in claret with a 4px claret underline sitting on the ink rule."
    textColor: "{colors.ink}"
    activeTextColor: "{colors.accent}"
    activeBorderBottom: "4px solid {colors.accent}"
    gap: "{spacing.2xl}"

  footer:
    description: "A single ruled line of links, centred, under a 1px ink rule. Links hover to claret."
    textColor: "{colors.ink}"
    borderTop: "1px solid {colors.ink}"
    padding: "{spacing.2xl}"

  button-primary:
    description: "Claret fill. The one primary action of a view (Add, Save, Import statement, Approve all, Sign out, Get started)."
    backgroundColor: "{colors.primary}"
    textColor: "{colors.on-primary}"
    typography: "{typography.control}"
    rounded: "{rounded.sm}"
    padding: "{spacing.sm} {spacing.lg}"

  button-outline:
    description: "Deeper-paper (canvas-soft) fill with a 1px field-border edge: softer than ink, so the one filled primary leads, and still 3:1. Secondary actions."
    backgroundColor: "{colors.canvas-soft}"
    textColor: "{colors.ink}"
    borderColor: "{colors.field-border}"
    typography: "{typography.control}"
    rounded: "{rounded.sm}"
    padding: "{spacing.sm} {spacing.lg}"

  button-destructive:
    description: "Deeper-paper (canvas-soft) fill, red label and red border; hover fills sky. Always behind a confirm step, and placed after Cancel."
    backgroundColor: "{colors.canvas-soft}"
    textColor: "{colors.negative}"
    borderColor: "{colors.negative}"
    typography: "{typography.control}"
    rounded: "{rounded.sm}"
    padding: "{spacing.sm} {spacing.lg}"

  toolbar-tool:
    description: "A 34px control in the toolbar row above a sheet. Edged in field-border; an active toggle fills claret."
    backgroundColor: "{colors.canvas-soft}"
    textColor: "{colors.ink}"
    borderColor: "{colors.ink}"
    typography: "{typography.control}"
    rounded: "{rounded.sm}"
    height: 34px
    padding: "0 {spacing.md}"

  text-input:
    description: "Form field. A slip of brighter paper with a firm edge; on focus the border and a 1px ring turn oxford blue."
    backgroundColor: "{colors.field}"
    textColor: "{colors.ink}"
    borderColor: "{colors.field-border}"
    focusBorderColor: "{colors.focus}"
    typography: "{typography.body-md}"
    rounded: "{rounded.sm}"
    padding: "{spacing.sm} {spacing.md}"

  tick-box:
    description: "An 18px box ruled in ink on field paper, ticked by hand: the mark is drawn in claret and runs past the box's corner. Its target is 40px, 44px on touch."
    backgroundColor: "{colors.field}"
    borderColor: "{colors.ink}"
    markColor: "{colors.primary}"
    rounded: "{rounded.sm}"
    size: 18px

  page-header:
    description: "Serif headline (display-xl) with a 17px standfirst, actions aligned to its foot."
    typography: "{typography.display-xl}"
    textColor: "{colors.ink}"
    standfirstColor: "{colors.body}"

  sheet-row-head:
    description: "Column heads: 13px sans semibold in body colour, closed by a 2px ink rule."
    textColor: "{colors.body}"
    borderBottom: "2px solid {colors.ink}"

  sheet-row-section:
    description: "Section row (Income, Expenses, Assets): display-lg serif in claret, name and totals alike, 1px ink rule beneath."
    typography: "{typography.display-lg}"
    textColor: "{colors.accent}"
    borderBottom: "1px solid {colors.ink}"

  sheet-row-subhead:
    description: "Subhead row (Fixed / Variable / Discretionary, the income sections, the balance buckets): 16px serif label with a 4px bar in its section colour; figures stay in the sans."
    textColor: "{colors.ink}"

  sheet-row-item:
    description: "Line item. 1px hairline beneath, no vertical rules; amounts right-aligned in tabular figures."
    backgroundColor: "{colors.canvas}"
    textColor: "{colors.ink}"
    typography: "{typography.body-md}"
    padding: "{spacing.sm} {spacing.md}"

  sheet-row-totals:
    description: "Section subtotal. 1px ink rule above, semibold label and figures."
    borderTop: "1px solid {colors.ink}"

  sheet-row-grand:
    description: "The bottom line (Left over, Net worth). amount-xl serif on canvas-soft between two 2px ink rules."
    backgroundColor: "{colors.canvas-soft}"
    textColor: "{colors.ink}"
    typography: "{typography.amount-xl}"
    padding: "{spacing.md} {spacing.md}"

  brief-strip:
    description: "The month in brief: a big serif figure, then up to three computed notes led in claret, each toned by what it says. 2px ink rule above, strong hairline below."
    borderTop: "1px solid {colors.ink}"
    borderBottom: "1px solid {colors.hairline-strong}"
    padding: "{spacing.lg} 0 {spacing.xl}"

  index-strip:
    description: "Ruled row of key figures: caps label, 32px serif figure, 13px delta with ▲▼. 2px ink rule above, 1px below, hairline-strong between tiles."
    borderTop: "2px solid {colors.ink}"
    borderBottom: "1px solid {colors.ink}"
    padding: "{spacing.lg}"

  ruled-section:
    description: "A page section opened by a 1px ink rule and a display-lg serif head. Dashboard panels, settings sections, plan sections."
    borderTop: "1px solid {colors.ink}"
    padding: "{spacing.lg} 0 {spacing.xl}"

  status-pip:
    description: "Save-state indicator in the toolbar row: a coloured dot and a caps label, no box, so it never reads as a button."
    textColor: "{colors.body}"
    typography: "{typography.kicker}"
    height: 30px
---
## Overview

**Creative North Star: "Market Pages"**

Balanced Money reads like the markets page of a serious financial paper. Each month is a page: a headline that states the verdict, a standfirst that says it in one sentence, a short brief explaining why, and below it a market-data table where every category is a quoted line with its budget, actual, distance from plan and share of the month. The aim is trust through formality, the register of a bank statement or a broadsheet, rather than the fintech default of KPI cards over a progress-bar table.

Every sentence of written feedback is computed. The budget headline, standfirst and brief notes come from pure functions in `src/lib/insights/` (`monthBrief`, `balanceBrief`, `overallBrief`) working on the user's own rows. A note can only say what a row beneath it already shows; nothing is invented, and the same month always reads the same way.

The page is flat paper. Structure comes from rules: hairlines between rows, ink rules to open sections, a heavy ink rule under table heads and a pair of them around the bottom line. Nothing floats except overlays.

**Key Characteristics:**

- Warm salmon paper ground with near-black warm ink.
- Two faces: Source Serif 4 for headlines, section rows and big figures; Libre Franklin for tables, controls and body.
- Claret for the one primary action and as the house accent, teal-green and muted red for sign, and colour on the data: section dots, toned notes, distinct chart series.
- Ruled sections and ruled tables, no vertical rules, no card shadows.
- Near-square 2px corners.

## Colors

A paper-and-ink palette with two working hues: claret for action and the house accent, and a green/red pair that carries sign. Oxford blue stays on as the light scheme's focus colour and as the Fixed section code. Values are in the token contract above; dark-scheme values are under Colour Schemes.

### Primary

- **Claret** (`primary`): the fill of the primary button, Import statement and the "Get started" link, the active state of a toolbar toggle, and the pen tick in a tick box. It shares the accent's value, so a page's call to action and the place it asks you to look are one colour. Label on top is `on-primary`.
- **Oxford Blue** (`focus`): the focus colour for inputs, the focused sheet cell and the keyboard focus ring — kept apart from the claret so a focused primary button still shows its ring.

### Accent

- **Claret** (`accent`): the house accent. The active nav link and its 4px underline, the bold lead-in of each brief note, footer link hover, focus outlines on the mobile menu, the name and totals of a sheet's section rows, and the Net series on the cash-flow chart. It marks where to look, and as `primary` it fills the one main action.

### State

- **Sky** (`hover`): the fill of the control under the pointer: an outline or destructive button, a toolbar tool, a tick box, the month picker's months, a page number, a date preset, an info button, the drawer's close button, an option in the category picker. A control that is already filled (the current month, an active toggle) keeps its fill, and the fill only appears where a pointer can hover, so a tapped button on a phone does not keep it. It is the one cool tint among warm surfaces, so a hovered control never turns the colour of what it sits on. The paper tints used to do this job, and on a drawer footer or a hovered row they made the control disappear into its background.

### Neutral

- **Salmon Paper** (`canvas`): the page and every table cell.
- **Deeper Paper** (`canvas-soft`): the grand-total row, group (parent) rows in a sheet, a hovered ledger row, and a boxed button at rest: outline and destructive buttons, toolbar tools and the toolbar's select, Filters, page numbers, the money in/out toggle, date presets. On the page's own colour only their outline set those buttons apart, so they read as drawn on the paper rather than as things to press. `band-soft` shares the value.
- **Overlay** (`overlay`): the fill of a surface floating over the page: the category picker's popover and its phone panel. In light it is the page's paper and the shadow lifts it; in dark it is a step lighter than `canvas-soft`, because a shadow barely shows on a dark page.
- **Field** (`field`) and **Field Border** (`field-border`): every boxed form field — inputs, selects, text areas — in the app, drawers and dialogs, except the toolbar's select, which takes the `canvas-soft` fill of the buttons beside it. The fill is a brighter paper than the page so a field reads as somewhere to write; the edge clears 3:1 against the field and every surface, as WCAG asks of an input boundary. Cells edited in place on a sheet stay transparent.
- **Band** (`band`): the deepest paper tint. In the app it is not used; on the public landing page it fills the call-to-action band and the step markers. It is a tint of the paper, not a dark strip.
- **Ink** (`ink`): headlines, body figures, every structural rule (masthead, footer, section openers, table head rule, grand-total rules). `ink-soft` is a half-step lighter for secondary emphasis; `on-band` matches ink.
- **Body** (`body`): standfirsts, table column heads, caps labels over figures, chart axis ticks. `body-on-band` matches it.
- **Body Muted** (`body-muted`) and **Dim** (`dim`): quieter text. Dim marks a £0 or empty amount and "On budget"; both clear 4.5:1 on canvas and canvas-soft.
- **Hairline** (`hairline`): row rules, card and overlay borders, the empty track behind a share bar, chart gridlines.
- **Hairline Strong** (`hairline-strong`): the rule closing the brief strip, dividers between index-strip tiles. `hairline-band` shares the value.

### Semantic

- **Positive** (`positive`): a teal-green for a favourable figure: under budget, money in, a rise in net worth, the left-over figure when there is one.
- **Positive Wash** (`positive-soft`): a pale wash of the same green: behind the brief note that says where the month saved, and the flash on a ledger row the user has just recategorised, which fades back in under a second (none at all under reduced motion). Every text token clears 4.5:1 on it, so the row stays readable while it shows.
- **Negative** (`negative`): a muted red for an adverse figure, destructive button labels and errors.
- **Negative Wash** (`negative-soft`): the red twin of the positive wash, behind the brief note that says where the month ran over.
- No warning, info or success colours beyond these two.

### Section Codes

- **Fixed** (`section-fixed`, oxford), **Variable** (`section-variable`, burnt orange), **Discretionary** (`section-discretionary`, claret). Each spending section keeps one colour wherever it appears: the 4px bar on its budget subhead row, its share bars, and its dashboard spending chart. They are graphics, so they answer to 3:1 against the page.
- **Income sections** borrow the plan's hue for the same kind of income, so it matches the plan's cash-flow chart: Salary `chart-isa`, Side income `chart-other-asset`, Investments `chart-cash`, Pensions `chart-db-pension`, Other `chart-gia`.
- **Balance buckets** borrow the plan's hue for what each typically holds: Current `chart-cash`, Medium-term `chart-isa`, Long-term `chart-pension`, Property `chart-property`, Other `chart-other-asset`. Assets and liabilities share a bucket's colour; it marks how soon, not which side.
- Debt payments and Transfers and saving carry no bar.
- **Category dots:** an 8px dot before each category name on the budget sheet and in the ledger's category picker, in its section's colour; transfers and debt payments take `transfer`, a slate violet that is neither spending nor income.

### Named Rules

**The Sign Only Rule.** Green and red mean favourable and adverse, nothing else. They colour figures, deltas, variance words and chart series that are money in or out; never a headline or a button fill. The one tint they allow is the brief note's: a 4px edge and a pale wash of red where the month ran over, of green where it saved (a note that held takes a dim edge on `canvas-soft`).

**The Claret Points Rule.** Claret locates: the page you are on, the lead-in of a note. If it is not helping the reader find something, use ink.

**The Sky Is The Pointer Rule.** Sky means the pointer is on this control, and nothing else. It never fills a surface or a button at rest, and rows are not controls: a hovered row keeps `canvas-soft`.

## Typography

**Display Font:** Source Serif 4 (with Georgia, Times New Roman), loaded by `next/font` as `--font-serif`.

**Body Font:** Libre Franklin (with system-ui), loaded as `--font-sans`.

**Character:** a newspaper's serif for what you read as a headline or a bottom line, a sturdy grotesk for what you scan in a column. The serif is always bold (700); the sans runs 400 to 700.

### Hierarchy

| Token | Size | Weight | Line height | Use |
|---|---|---|---|---|
| `display-xl` | 32px serif | 700 | 1.12 | Page headline (the month's verdict on Budget); index-strip figures. |
| `display-lg` | 20px serif | 700 | 1.25 | Section heads: sheet section rows, dashboard panels, settings sections. |
| `amount-xl` | 20px serif | 700 | 1.25 | Grand-total row ("Left over", "Net worth"). |
| `body-md` | 14px sans | 400 | 1.5 | Body copy and sheet cells. |
| `body-md-strong` | 14px sans | 500 | 1.5 | Emphasis in body text. |
| `amount` | 14px sans | 400 | 1.5 | Cell figures. |
| `amount-strong` | 14px sans | 500 | 1.5 | Roll-up figures on group rows. |
| `control` | 14px sans | 600 | 1.15 | Buttons, toolbar tools and selects. Sentence case. |
| `kicker` | 12px sans caps | 700 | 1.2 | The label over a figure: index-strip labels, the brief's "Left over", plan verdict stats, the status pip. Tracked 0.04em. |

Sizes outside the tokens, each used in one role:

- **40px serif** for the brief strip's left-over figure, coloured by sign.
- **26px serif** for the masthead wordmark (21px on a phone).
- **17px sans** for the standfirst under a page headline, capped at 720px wide.
- **16px serif** for sheet subhead rows (Fixed, Variable, Discretionary).
- **15px sans** semibold for nav links, and regular for brief notes.

The public pages (front page, features, articles) set larger, as a paper's front page does. These sizes live in `src/components/editorial/Editorial.styled.ts` and are used nowhere in the app:

- **38–64px serif** (fluid, `clamp(38px, 4.8vw, 64px)`), line height 1.04, for the front-page and article headline.
- **26–36px serif** (fluid) for section heads ("Inside", "More").
- **26px serif** for story headlines.
- **20px sans** (18px on a phone), line height 1.45, for the editorial standfirst, capped at 60ch.
- **16px sans**, line height 1.6, for story teasers, and for the call-to-action links at 44px tall.
- **14px serif italic** for picture captions; **14px sans** for the trust line under the actions.

Headlines use `text-wrap: balance`; standfirsts, teasers, captions and the trust line use `text-wrap: pretty`, so no line ends on a lone word at any width.
- **13px sans** for table column heads (semibold), deltas, share-of-spend percentages and dense UI.

### Figures

Every right-aligned cell sets `tabular-nums`, so a column of amounts lines up digit for digit. Amounts carry the currency symbol and two decimals. Amount columns are right-aligned; labels are left-aligned.

### Named Rules

**The Serif Is News Rule.** The serif sets what the page is telling you: headlines, section heads, the bottom line and the big figures. Table cells, controls and running text stay in the sans.

**The Sentence Case Rule.** Headlines, buttons, column heads and nav links are sentence case. Capitals belong only to the 12px label over a figure.

## Layout

### Spacing

A 4px base. Tokens run `xxs` 2px to `5xl` 48px, plus `section` 80px. Page shells use `3xl` 32px top, `2xl` 24px sides and `5xl` 48px bottom; sides drop to `lg` 16px on a phone. The masthead and footer contents sit in the same column, with `2xl` 24px sides on desktop and `lg` 16px on a phone, so the wordmark lines up with the headline beneath it. The footer's links are centred in that column.

### Container

Page content caps at 1240px and centres. The masthead and footer rules run full width; their contents keep to the same 1240px column.

### The sheet grid

The budget sheet has six columns: Category · Budget · Actual · vs budget · Share · Notes, at `minmax(180px, 1.2fr) max-content max-content max-content max-content minmax(160px, 1fr)`. The sheet owns the columns and every row is a subgrid of them, so the four figure columns are as wide as their widest figure, never narrower than a floor the cells hold (120px each, 150px for Share). A figure never wraps and never runs into its neighbour; a sheet too narrow for its figures scrolls sideways instead. Below 992px the floors narrow (110px, 140px) and the sheet scrolls sideways once the columns outgrow it, with the Category cell pinned left. Below 768px the sheet keeps three columns (Category, Budget, Actual at `minmax(130px, 1fr) max-content max-content`, 95px floors, a 320px row) and hides the rest, so a 360px phone shows the whole row unless a figure is wider than its floor.

The balance sheet has four: Account · Value · Since (the previous month, such as "Since Sep 2026", or "Change" when there is none) · Notes.

### Page order

A signed-in page reads top to bottom: page header (headline, standfirst, actions), then the brief or index strip that states where you stand, then the toolbar row, then the table or ruled sections. The first answer comes before any control.

### Breakpoints

| Name | Width | Changes |
|---|---|---|
| Phone | up to 767px | Masthead becomes wordmark plus menu button; the link row moves into a full-screen menu. Page header stacks. Brief strip goes one column, index strip two-up. Sheets drop to three columns. Toolbar groups stretch to full-width rows. |
| Tablet | 768–991px | Brief strip two columns. Sheets narrow and pan with the first column pinned. |
| Desktop | 992px and up | Full six-column budget grid; brief strip is the figure plus three note columns. |

The plan's verdict banner stacks its figures two-up at 640px.

### Touch targets

Buttons and links in the mobile menu are at least 44px tall, and sheet cells reach 44px on a phone through 12px vertical padding. Toolbar tools stay at 34px because each stretches to a full-width share of its row, so the width carries the target.

## Colour Schemes

Two schemes, both first-class. Every colour token resolves to a CSS custom property (`--c-<token>`), so one set of components serves both and the browser does the switching.

- **Light** is the default and is the paper described above.
- **Dark** is its own ramp, not an inversion: a warm near-black page with light warm ink. Sign, section and chart hues are lightened until they clear the contrast floor on the dark page.

Surfaces rise in the same order in both: `canvas` → `canvas-soft` → `band`. In dark they get lighter as they rise.

| Token | Dark value |
|---|---|
| `primary` | #E59AAB |
| `on-primary` | #1C1815 |
| `ink` | #F7EEE6 |
| `ink-soft` | #EADFD5 |
| `body` | #D3C5B8 |
| `body-muted` | #B8A99B |
| `dim` | #AE9F91 |
| `hairline` | #362E28 |
| `hairline-strong` | #4A3F37 |
| `canvas` | #1C1815 |
| `canvas-soft` | #27211D |
| `overlay` | #332B25 |
| `field` | #2A231E |
| `field-border` | #837262 |
| `band` | #352C26 |
| `band-soft` | #27211D |
| `on-band` | #FFFFFF |
| `body-on-band` | #D3C5B8 |
| `hairline-band` | #4A3F37 |
| `positive` | #5FC79C |
| `positive-soft` | #1E3329 |
| `negative` | #F38E80 |
| `negative-soft` | #3A2321 |
| `focus` | #F7EEE6 |
| `hover` | #22364E |
| `accent` | #E59AAB |
| `chart-rate` | #E9A23B |
| `chart-budget` | #8C8177 |
| `chart-cash` | #43B9C6 |
| `chart-isa` | #4CC38A |
| `chart-gia` | #9B7BE0 |
| `chart-property` | #E2A64B |
| `chart-other-asset` | #E47BA6 |
| `chart-pension` | #7F97F2 |
| `chart-db-pension` | #D96A45 |
| `chart-debt` | #F0725F |
| `section-fixed` | #7FA9E6 |
| `section-variable` | #E39A4F |
| `section-discretionary` | #E58AA6 |
| `transfer` | #A99BD6 |

Which scheme applies is decided by a `data-theme` attribute the server writes onto `<html>` from the user's stored preference:

| Preference | Attribute | Result |
|---|---|---|
| System (default) | *none* | `prefers-color-scheme` decides, and keeps deciding |
| Light | `light` | Light, whatever the OS says |
| Dark | `dark` | Dark, whatever the OS says |

Resolving this on the server avoids a flash of the wrong scheme. Every text token in both schemes is asserted against 4.5:1 and every graphic token against 3:1 in `src/lib/palette.contrast.test.ts`.

## Elevation & Depth

The page is flat. Depth is drawn with rules, not light.

| Weight | Treatment | Use |
|---|---|---|
| Hairline | 1px `hairline` | Between sheet rows, chart gridlines, card and overlay borders. |
| Field edge | 1px `field-border` | Every boxed form field. |
| Strong hairline | 1px `hairline-strong` | The foot of the brief strip, dividers between index-strip tiles. |
| Ink rule | 1px `ink` | Masthead foot, footer top, under a sheet section row, above a subtotal, opening every ruled section. |
| Heavy ink rule | 2px `ink` | Under the table column heads; the first rule under a page heading (above the brief strip, the index strip, the plan verdict and the Transactions sections); both sides of the grand-total row. |
| Tint | `canvas-soft` fill | Grand-total row and group rows. |
| Float | soft shadow plus scrim | Overlays only: drawers, popovers, menus, toasts. |

### Named Rules

**The Rules Not Boxes Rule.** A section is opened by an ink rule and a serif head, not wrapped in a card. Dashboard panels, settings sections and plan sections all follow it.

**The Nothing Floats Rule.** Shadows belong to things that sit above the page: drawers, popovers, toasts, dialogs. Never on an inline card, a row or a panel.

## Shapes

Corners are near-square. `sm` 2px is the radius for buttons, toolbar tools, inputs, cards and overlays. `none` is used on rules and table rows. `full` appears only on dots: the status dot in the plan verdict and the drag handle on a mobile bottom sheet.

Lines are horizontal. Tables have no vertical rules; columns are held apart by alignment and padding. The only vertical marks are the hairline dividers between index-strip and verdict figures, and the 4px colour bar on a subhead row or the active item in the mobile menu.

## Motion

The page is still. Motion is used only where it says what just happened, and it is brief.

- **Arriving surfaces** (popovers, pickers, panels, confirm dialogs): fade in and rise 4px over 120ms, ease-out. The side drawer slides, as before.
- **Leaving rows**: a ledger row that a categorise or delete removes fades over 160ms before it goes.
- **State changes on a control** (button hover, Approve turning to Approved, a switch): colour or opacity over 100–150ms.
- **Reduced motion**: arriving and leaving animations are dropped when the system asks for reduced motion.
- **Never:** charts (see Data visualization), figures counting up, anything that loops other than the loading skeleton's slow pulse.

The helpers live in `src/lib/motion.ts`.

## Components

### Masthead

Two tiers on a paper ground, sticky to the top. The upper tier is the "Balanced Money" wordmark in 26px bold serif on the left; the lower tier is a plain text link row in 15px semibold sans, 24px apart. The account action ("Sign out" when signed in; a "Sign in" link and a claret "Get started" link when signed out) sits on the right, spanning both tiers and centred between them, so it balances against the masthead as a whole rather than the wordmark alone. The whole masthead closes on a 1px ink rule; the active page is set in claret with a 4px claret underline that sits on that rule. Hover draws a strong-hairline underline. Below 768px the masthead is 56px tall with the wordmark and a 44px menu button; the menu opens full-screen with 17px links ruled by hairlines and the active link marked with a 4px claret bar.

### Footer

One ruled line, centred in the page column: a 1px ink rule above, "Balanced Money" in 13px dim, then links in 14px ink (Features, Guide, Design, Engineering, Privacy, Cookies, Terms) that turn claret and underline on hover. On a phone each link is a 44px-tall target and the wrapped rows close up, so the footer stays short. The public pages' footer stacks its links in two columns, each a 44px row on a phone.

### Page Header

A claret kicker in 12px caps naming the page and its period ("Budget · October 2026"), then a 32px serif headline, a 17px body-colour standfirst up to 720px wide, and the page's actions aligned to the foot on the right (stacked below on a phone). The kicker is how a page is named: the headline under it is a sentence about the user's money, not the page title. Budget, Balance, Dashboard and Transactions compute their headline and standfirst from the user's own figures; Plan's headline is its verdict.

### Buttons

- **Shape:** 2px corners, 8px by 16px padding, `control` type (14px semibold, sentence case). Labels never wrap.
- **Primary:** claret fill, `on-primary` label. One per view. Hover drops to 85% opacity.
- **Outline:** `canvas-soft` fill, ink label, 1px `field-border` edge. Hover fills `hover`.
- **Destructive:** `canvas-soft` fill, red label, red border; hover fills `hover`. A hairline edge read as disabled beside Cancel. Always behind a confirm step or, for account-level actions, a type-to-confirm panel. An inline confirm reads "Remove? **Yes, remove** · Cancel", the yes in red.
- **Disabled:** 50% opacity, not-allowed cursor.
- **Text buttons** (Edit, Remove, a table's inline links) have no box to fill, so under the pointer their words turn ink. A red one stays red.
- **Small controls** (the info "i", a filter chip's ×, Note and Details) reach 4px past their drawn edge, 8px on touch, so a 16px button is a 24px target.

### Toolbar

One row above a sheet: the primary Add first, secondary actions after, the month stepper pushed right, Delete apart. Tools are 34px, edged in `field-border` on `canvas-soft` (the toolbar's select too), `control` type, 2px corners; an active toggle fills claret, and a tool under the pointer fills `hover`. On a phone each group becomes a full-width row of evenly stretched tools, and row-scoped groups appear only while a row is selected. The status pip (12px caps label and a coloured dot: green saved, muted saving, red error) sits at the row's right end with no box: it is status, not a control, and a box made it read as a disabled button.

### The Sheet

A market-data table on paper.

- **Column heads:** 13px semibold sans in body colour, closed by a 2px ink rule.
- **Section rows** (Income, Expenses, Assets, Liabilities): 20px serif in claret, 24px space above, a 1px ink rule beneath, carrying the section's totals.
- **Subhead rows** (Fixed, Variable, Discretionary, the income sections, and the balance buckets): 16px serif label; figures stay in the sans at 600 so the column reads as one. Each carries a 4px bar in its section colour on the left (see Section Codes).
- **Item rows:** 14px sans, 8px by 12px padding (12px by 8px on a phone), a hairline beneath, no vertical rules. Nesting is shown by indent only: 32px, 48px, 64px.
- **Group rows:** a parent whose figures roll up its children is tinted `canvas-soft` with weight-500 figures.
- **Subtotal rows:** a 1px ink rule above, semibold label and figures.
- **Grand total:** "Left over" on Budget, "Net worth" on Balance. 20px serif on `canvas-soft` between two 2px ink rules. The balance sheet colours net worth by sign.
- **Focused cell:** a 2px oxford outline inside the cell and a 7px square handle at its bottom-right corner.
- **Zero cells:** a £0 or empty figure is set in `dim`.

The insight columns on Budget. Their column heads are hidden from sight, because "£12.00 over" and a bar with its percentage say what they are; screen readers still announce each column by name.

- **vs budget:** the distance from plan in words, such as "£12.00 over" or "£40.00 under", semibold and coloured favourable or adverse. A row that landed on plan reads "On budget" in dim; a row with nothing budgeted or spent is blank.
- **Share:** a 64 by 8px bar on a hairline track, filled to scale in the row's section colour, followed by the percentage in 13px. A spending row's share is of the month's spending; an income row's is of the month's income. The Income, Expenses and Left over rows show none, since each is the whole of itself.

On Balance, the **Since** column shows each account's movement against the previous month as ▲ or ▼ and the amount.

### The Brief Strip

"The month in brief", under the Budget page header. A 2px ink rule above and a strong hairline below. On the left, a 220px column with the 12px caps label "Left over" (or "Short"), the figure in 40px serif coloured by sign, and "£x planned" in 13px. Beside it, up to three notes in 15px ink, each opening with a bold claret lead-in, like a news brief. A note is toned by what it says: where it ran over takes a 4px `negative` edge on `negative-soft`, where you saved a `positive` edge on `positive-soft`, what held a `dim` edge on `canvas-soft`; any other note stays plain. The dashboard uses the same strip without the figure, because its index strip already shows it. Notes come from `monthBrief`; the strip renders nothing when there is nothing to say.

### The Index Strip

The dashboard's key figures, set like a market index row: a 2px ink rule above, 1px below, tiles divided by strong hairlines. Each tile has a 12px caps label, the figure in 32px serif with tabular figures, and a 13px delta (▲, ▼ or →) coloured by whether the move is good, followed by its comparison in body colour. Two-up on a phone, with the second row ruled off.

### Plan Verdict

The plan opens with a verdict banner between a 2px ink rule and a 1px one: a status label with a coloured dot (green on track, red not), a serif headline, a short explanation, and on the right the pulled-out ages and figures under 12px caps labels, divided by hairlines.

### Ruled Sections

Dashboard chart panels, settings sections and plan sections each open with a 1px ink rule and a 20px serif head, with 16px above the content and 20px below. No card, no fill, no shadow.

Dashboard charts read as one column, so they share their geometry (`dashboard/chartGeometry.ts`):

- **One amount-axis gutter** (56px) on every chart, so the plots stacked down a phone start on the same line.
- **Round gridlines.** Every amount axis steps 1, 2 or 5 × a power of ten. A per-category axis is fitted to the user's figures padded by a tenth of their size, so a small move on a large balance stays small.
- **Months evenly spaced,** always keeping the latest. Line charts keep their first and last points off the axis ends.
- **Legends and tooltips in series order** (Actual, Budget, 6-month avg; Income, Expense, Net, Savings rate), and legends left-aligned under the plot, not centred.
- **Point labels only where they fit.** The cash-flow chart labels every month's surplus while each month's band is wider than its widest chip; on a phone it labels the latest, best and worst months. Chips stay inside the plot. Every value is a tap away in the tooltip.
- Where two panels fit across, a lone last panel takes the whole row.

### The Front Page and Articles

The public site is a financial paper: articles, each one a link to the next level of detail.

- **Front page:** the lead article only says what Balanced is: the h1, a standfirst that leads with the spender's payoff (bring in a statement, see where your money went) and offers the budget, savings and plan as what comes next, Get started and Sign in at 44px, a trust line worded as a lasting value (you choose what goes in, export or delete any time), and the lead picture with an italic caption. Below, an "Inside" section in the order a month runs: transactions and budget in two columns, the dashboard's chart story across the page, then balance and plan, with Plan last as where the app grows. Then a "More" row of three: what you need to start (links to sign-up), the guide, and settings. The engineering tour lives in the footer. No sample figures, no in-page jump links.
- **Stories** are whole-card links: picture, 26px serif headline 16px below it, two-sentence teaser, and the one-word name of where it goes in claret. Every story picture sits in the same 2:1 frame, cropped from the top, so pictures side by side share a height and their headlines line up; an article page shows the plate whole. Stacked on a phone, the dashboard lead puts its picture first like the rest. Columns are divided by hairlines; each story is ruled off above.
- **Article pages** (`/features/<slug>`) use one template: headline and standfirst across the page, then a 720px column of ruled sections with pictures and italic captions, "The small print" as ruled briefs in three columns, and the way in. The content is plain data (`src/lib/editorial/features.ts`), so a future blog can reuse the template.
- **Navigation labels are one word:** Features and Guide in the signed-out bar; the footer's Features, Guide, Engineering, Design, Terms, Privacy, Cookies.
- **Pictures are plates,** never whole-app screenshots: a crop of one region of a screen, captured at 2x so its text is legible where it is shown, with a phone plate beside each one: the same section as a phone renders it, swapped in below 761px and shown whole, so a phone downloads only the plate it can read. Every plate also has a dark twin shot from the same screen in the dark scheme; the page shows whichever matches it (the OS scheme, or a signed-in user's stored choice) and the other, hidden and lazy, is never fetched.

### Forms and Inputs

Boxed fields take the `field` fill and a 1px `field-border` edge (3:1 against every surface), 2px corners, at least 36px tall with 8px by 12px padding in `body-md`, wherever they appear: page, drawer or dialog. Labels sit above in `control` type, sentence case. Placeholder text is dim. On focus the border turns oxford and a 1px oxford ring is added. Every link, button and field that receives keyboard focus without its own treatment gets a 2px `focus` outline offset 2px; text selection is claret on paper.

A tick box is for a choice that waits for Apply, Import or Save; a setting that takes effect the moment it is flipped is a switch (the `Switch` component). Tick boxes are the `Checkbox` component, never the browser's own: an 18px box with a 1.5px ink edge on `field` paper and 2px corners, sitting before its label on one line. Ticked, the paper stays and a pen tick is drawn across it in claret, running past the box's top-right corner, as a statement is ticked off by hand. A box that stands for a partly selected set (the ledger's select all) shows a dash instead. Hover fills the box `hover`, disabled drops it to 50% opacity, and keyboard focus takes the shared 2px outline. The target is larger than the box: 40px across, 44px under a finger. Radios take claret (`accent-color`).

The plan's assumptions are the one written-on-the-line variant: values on a `canvas-soft` strip with a 2px claret rule beneath and no box, so a dense panel of numbers reads as one set of entries. A date of birth there sits on that strip too.

Every date is the `DateField` component: one boxed field in three typed parts, laid out in the user's date format from Settings (DD/MM/YYYY by default, or MM/DD/YYYY, or YYYY-MM-DD), with the calendar icon at its right end. Never the browser's own date control: it follows the browser's language rather than the user, so it can read mm/dd/yyyy to a UK user, and its calendar is a slow way back to a birth year. Three sizes: compact in a dense panel (the plan's assumptions); full width at a field's 36px under a form label in a drawer or dialog (the transaction filters, the add dialog, an account's terms); and 44px on the plan's first-run card, where the date is the only question.

### Cards and Overlays

The `Card` primitive is paper with a 1px hairline border, 2px corners and 16px padding, used for auth forms and contained panels. Drawers, popovers and menus are paper with a hairline border and a soft shadow over a light scrim; on a phone a drawer becomes a bottom sheet with a round drag handle.

Every dialog has the same anatomy: an optional claret kicker, a 20px serif title, a close × top right, the fields, then a footer with Cancel first and the action last. Editors that save as you go say so in the footer instead ("Changes save as you go", or "Changes update your plan instantly" in the plan). A row created by an Add button and closed untouched is discarded.

View switches read like the masthead nav: words on a hairline rule, the chosen one in claret with a 3px claret underline. No frame, no filled pill. The plan uses one for its charts (Net worth · Cash flow · Liquid assets) and one for its record lists (Assets · Liabilities · Income · Expenses · Events), where each tab carries its row count in dim 13px so a closed list still says what it holds. Both are the `ViewSwitch` component.

The plan's lists open with a ruled section head, "What the plan is built from", a sentence saying the rows are copied from the accounts and budget, and the sync state at the end of that line: a primary "Sync with latest — N changes" button when something has changed, otherwise the words "✓ Up to date with your accounts and budget". A state with nothing to do is said, never shown as a disabled button.

## Data visualization

Charts have their own colour grammar: series identity rather than sign on a figure.

- **Positive** for money in and what you own: income bars, asset lines.
- **Negative** for money out and what you owe: expense bars, liability lines.
- **Claret** (`accent`) for the derived line to read: Net on the cash-flow chart.
- **Burnt orange** (`chart-rate`) for a rate on a secondary axis, the savings rate. Dashed.
- **Body** for the net-worth line on the balance trend, above the coloured series, and for the zero reference line.
- **Section colours** for the three spending-section charts, with `chart-budget` for the budget reference line.
- **Plan wrapper hues** (`chart-cash`, `chart-isa`, `chart-gia`, `chart-property`, `chart-other-asset`, `chart-pension`, `chart-db-pension`) for the plan's stacked charts. Seven hues cannot all be told apart under colour-vision deficiency, so the stacked plan charts add a texture as a second channel.

Conventions:

- **Dash patterns are identity.** Where series share a colour the dash tells them apart, so every legend draws each entry's true colour and dash.
- **Gridlines** are horizontal hairlines only; axis ticks are 11px in body colour.
- **No animation.** Every chart sets `isAnimationActive={false}`.
- **No gradients or decorative fills.** Charts keep the same flat, ruled restraint as the sheet.
- Tooltips carry full-precision amounts; axis ticks abbreviate (£8k).

## Do's and Don'ts

### Do:

- **Do** lead every signed-in page with its answer: the headline, the brief or index strip, then the controls.
- **Do** compute every written sentence from the user's rows with a pure function in `src/lib/insights/`, and say only what a row on the page shows.
- **Do** open sections with a 1px ink rule and a 20px serif head, and close table heads with a 2px ink rule.
- **Do** keep the grand total between two 2px ink rules, one per table.
- **Do** set amounts right-aligned in tabular figures with the currency symbol and two decimals; dim a £0.
- **Do** carry a spending section's colour everywhere that section appears: subhead bar, share bars, dashboard chart.
- **Do** use claret for the one primary action in a view, and `field-border`-edged outline buttons for the rest.
- **Do** keep 2px corners on every control and container.

### Don't:

- **Don't** wrap a page section in a card with a shadow; rule it instead.
- **Don't** draw vertical rules inside a table.
- **Don't** use green or red for anything but a favourable or adverse figure or a money-in or money-out series.
- **Don't** fill more than one button per view; claret both locates and acts, so two filled buttons point two ways.
- **Don't** set table cells, controls or running text in the serif.
- **Don't** write a headline, standfirst or note that is not computed from the user's data.
- **Don't** shadow anything that does not float above the page.
