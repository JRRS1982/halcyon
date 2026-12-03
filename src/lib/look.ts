/**
 * PREVIEW ONLY — not for merge.
 *
 * Three iterations of the "step 3" restyle, switched at runtime so the owner
 * can compare them on the same pages. `?look=a|b|c` picks one and remembers it
 * in this browser; `?look=off` forgets it. With no look set the app renders
 * exactly as #289 does.
 *
 * The choice lives on `<html data-look>`, set by an inline script before first
 * paint, so the root layout stays static and nothing reads it on the server.
 * Everything else is CSS keyed on that attribute (lookCss below), plus the
 * plan charts, which read it through useLook().
 */
export const LOOKS = ["a", "b", "c"] as const;
export type Look = (typeof LOOKS)[number];

export const lookScript = `(function(){try{
var k="halcyon-look",q=new URLSearchParams(location.search).get("look"),v;
if(q==="off"){localStorage.removeItem(k)}else if(q==="a"||q==="b"||q==="c"){localStorage.setItem(k,q);v=q}else{v=localStorage.getItem(k)}
if(v==="a"||v==="b"||v==="c"){document.documentElement.setAttribute("data-look",v)}
}catch(e){}})();`;

/* ------------------------------------------------------------------------ */
/* Tokens                                                                    */
/* ------------------------------------------------------------------------ */

// Step 2, shared by every look: a page a shade deeper, raised panels, and in
// dark three levels — page < panel < bar/popover.
const LIGHT = `
  --look-page: #F2DECB;
  --c-canvas: #FFF8F2;
  --c-canvasSoft: #FBF0E6;
  --c-field: #FFFFFF;
  --c-overlay: #FFFFFF;
  --c-hairline: #F0DFD0;
  --look-bar: #FFF8F2;
  --look-pop: #FFFFFF;
  --look-panel-border: #E8CDB7;
  --look-strip: #FBEDE1;
  --look-row-hover: #FCEFE4;
  --look-track: #F0DFD0;
  --look-shadow-a: 0 1px 2px rgba(90, 55, 30, 0.06), 0 10px 26px rgba(90, 55, 30, 0.08);
  --look-shadow-b: 0 2px 4px rgba(90, 55, 30, 0.08), 0 14px 34px rgba(90, 55, 30, 0.13);
  --look-pop-shadow: 0 8px 28px rgba(60, 35, 20, 0.18);
`;
const DARK = `
  --look-page: #110E0C;
  --c-canvas: #1F1A16;
  --c-canvasSoft: #27211C;
  --c-field: #2A231E;
  --c-overlay: #2F2823;
  --c-hairline: #2E2621;
  --look-bar: #2A241F;
  --look-pop: #2F2823;
  --look-panel-border: #2F2822;
  --look-strip: #29221D;
  --look-row-hover: #29231E;
  --look-track: #362E28;
  --look-shadow-a: 0 1px 0 rgba(255, 255, 255, 0.03), 0 14px 32px rgba(0, 0, 0, 0.5);
  --look-shadow-b: 0 1px 0 rgba(255, 255, 255, 0.04), 0 18px 40px rgba(0, 0, 0, 0.6);
  --look-pop-shadow: 0 12px 34px rgba(0, 0, 0, 0.6);
`;

// Per-look shape: radius, shadow, padding, progress-bar height.
const SHAPE = `
:root[data-look="a"] {
  --look-r: 12px; --look-shadow: var(--look-shadow-a); --look-border: 1px solid var(--look-panel-border);
  --look-pad: 22px; --look-bar-h: 4px;
}
:root[data-look="b"] {
  --look-r: 16px; --look-shadow: var(--look-shadow-b); --look-border: 1px solid var(--look-panel-border);
  --look-pad: 24px; --look-bar-h: 8px;
}
:root[data-look="c"] {
  --look-r: 6px; --look-shadow: none; --look-border: 1px solid var(--look-panel-border);
  --look-pad: 20px; --look-bar-h: 3px;
}
@media (max-width: 767px) {
  :root[data-look] { --look-pad: 14px; }
}
`;

const L = ":root[data-look]";

/**
 * Generated once and injected by the root layout after the theme variables,
 * so these overrides win on order where specificity ties.
 */
export const lookCss = `
${L} { ${LIGHT} }
@media (prefers-color-scheme: dark) {
  :root[data-look]:not(:has([data-theme="light"])) { ${DARK} }
}
:root[data-look]:has([data-theme="dark"]) { ${DARK} }
${SHAPE}

/* ---- page and bars ---- */
${L}, ${L} body { background: var(--look-page); }
${L} [data-look-bar] {
  background: var(--look-bar);
  border-bottom-color: transparent;
  box-shadow: 0 1px 0 var(--look-panel-border);
}
${L} [data-look-pop] {
  background: var(--look-pop);
  box-shadow: var(--look-pop-shadow);
}

/* ---- panels ---- */
${L} [data-panel] {
  background: var(--c-canvas);
  border: var(--look-border);
  border-radius: var(--look-r);
  box-shadow: var(--look-shadow);
  padding: var(--look-pad);
  font-variant-numeric: tabular-nums;
  /* Lets a page grid shrink a panel to the screen; a wide chart pans inside it. */
  min-width: 0;
}
/* Zero specificity, so a child's own floor (the timeline's 480px) still wins. */
:where(${L} [data-panel]) > * { min-width: 0; }
${L} [data-panel]:has(> [data-plot-floor]) { overflow-x: auto; }
${L} [data-panel] [data-rule] { border-top: 0; border-bottom: 0; }
${L} [data-panel] [data-rule-top] { border-top: 0; }
/* The sheet's own cells keep their row rules; only its outer edge is a panel. */
${L} [data-panel][data-panel-flush] { padding: 0; overflow: hidden; }
@media (max-width: 991px) {
  ${L} [data-panel][data-panel-flush] { overflow-x: auto; }
}

/* The budget and balance toolbars sit on their sheet: one panel, two parts. */
${L} [data-panel]:has(+ [data-panel-flush]) {
  border-bottom: 0; border-bottom-left-radius: 0; border-bottom-right-radius: 0; padding-bottom: 8px;
}
${L} [data-panel] + [data-panel-flush] {
  border-top: 0; border-top-left-radius: 0; border-top-right-radius: 0; animation-delay: 0s;
}
/* ---- rows tint on hover ---- */
${L} [data-panel] [role="row"],
${L} [data-panel] tbody tr { transition: background-color 0.15s; }
${L} [data-panel] [role="row"]:not(:has([role="columnheader"])):hover > *,
${L} [data-panel] tbody tr:hover > td { background-color: var(--look-row-hover); }

/* ---- panels ease in ---- */
@keyframes look-rise { from { opacity: 0.35; transform: translateY(6px); } to { opacity: 1; transform: none; } }
${L} [data-panel] { animation: look-rise 0.35s ease-out both; }
@media (prefers-reduced-motion: reduce) {
  ${L} [data-panel] { animation: none; }
  ${L} [data-panel] [role="row"], ${L} [data-panel] tbody tr { transition: none; }
}

/* ---- key figures ---- */
${L} [data-key-figure] { font-weight: 800; font-variant-numeric: tabular-nums; }
${L} [data-total-row] > div:nth-child(n + 2) { font-weight: 800; }
:root[data-look="b"] [data-key-figure] { font-family: var(--font-serif), Georgia, serif; font-size: 1.32em; letter-spacing: -0.01em; }
:root[data-look="b"] [data-key-figure="lead"] { font-size: 54px; }
:root[data-look="c"] [data-key-figure] { font-family: var(--font-sans), system-ui, sans-serif; font-weight: 700; letter-spacing: -0.02em; }

/* ---- budget progress (actual vs budget) ---- */
${L} [role="row"] > div:has(> [data-look-progress]) { flex-wrap: wrap; align-content: center; }
${L} [data-look-progress] { flex-basis: 100%; }
:root:not([data-look]) [data-look-progress] { display: none; }
${L} [data-look-progress] {
  display: flex; align-items: center; gap: 6px; margin-top: 5px; width: 100%; min-width: 72px;
}
${L} [data-look-progress] > i {
  flex: 1; display: block; height: var(--look-bar-h); border-radius: 999px;
  background: var(--look-track); overflow: hidden;
}
${L} [data-look-progress] > i > b { display: block; height: 100%; border-radius: 999px; }
${L} [data-look-progress] > span { display: none; }
:root[data-look="b"] [data-look-progress] > span {
  display: inline; font-size: 11px; font-weight: 600; color: var(--c-dim); min-width: 3.2em; text-align: right;
}

/* ---- B: tinted header strip carrying the section title ---- */
:root[data-look="b"] [data-panel] > [data-panel-title] {
  margin: calc(-1 * var(--look-pad)) calc(-1 * var(--look-pad)) 16px;
  padding: 12px var(--look-pad);
  background: var(--look-strip);
  border-radius: var(--look-r) var(--look-r) 0 0;
  border-bottom: 1px solid var(--look-panel-border);
}

/* ---- C: hairline-only depth ---- */
:root[data-look="c"] [data-look-bar] { box-shadow: none; border-bottom: 1px solid var(--look-panel-border); }

/* ---- plan year card ---- */
${L} [data-year-card]:empty { display: none; }
${L} [data-year-card] > div {
  background: var(--c-canvasSoft); border: 1px solid var(--look-panel-border);
  border-radius: calc(var(--look-r) - 2px); box-shadow: none; min-width: 0;
  font-size: 13px; padding: 10px 14px;
}
:root[data-look="a"] [data-year-card] > div {
  display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 22px;
}
:root[data-look="a"] [data-year-card] > div > * { margin: 0; border: 0; padding: 0; gap: 8px; }
:root[data-look="b"] [data-chart-row] { display: grid; gap: 16px; }
@media (min-width: 1100px) {
  :root[data-look="b"] [data-chart-row] { grid-template-columns: minmax(0, 1fr) 240px; align-items: start; }
}
:root[data-look="b"] [data-year-card] > div { font-size: 13px; padding: 12px 16px; }
`.trim();

// The hooks the look stylesheet keys on, declared so styled-components'
// `.attrs()` accepts them. Absent a look, nothing matches them.
declare module "react" {
  interface HTMLAttributes<T> {
    "data-panel"?: string;
    "data-panel-flush"?: string;
    "data-panel-title"?: string;
    "data-rule"?: string;
    "data-key-figure"?: string;
    "data-total-row"?: string;
    "data-look-bar"?: string;
    "data-look-pop"?: string;
    "data-plot-floor"?: string;
  }
}
