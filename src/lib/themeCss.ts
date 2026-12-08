import {
  darkPalette,
  darkShadows,
  lightPalette,
  lightShadows,
  paletteToCss,
} from "./palette";

/**
 * How a user's stored preference is expressed.
 *
 * "SYSTEM" writes no attribute at all, which is what lets the media query below
 * do the deciding — so a user who has never touched the setting follows their
 * OS, and follows it live when they change it, without the app having to
 * listen for anything.
 */
export type ThemePreference = "SYSTEM" | "LIGHT" | "DARK";

export const themeAttribute = (
  preference: ThemePreference,
): "light" | "dark" | undefined => {
  if (preference === "LIGHT") return "light";
  if (preference === "DARK") return "dark";
  return undefined;
};

/**
 * The stylesheet backing every colour token, generated from the palettes so
 * there is one source of truth rather than a hand-maintained copy that drifts.
 *
 * The rules, in order:
 *
 *   1. light values on :root — the default.
 *   2. dark values when the OS asks for dark, *unless* the user has explicitly
 *      chosen light. The :not() is what makes an explicit choice beat the OS.
 *   3. dark values when a stored preference says dark.
 *
 * The stored preference is written onto a wrapper *inside* body, not onto
 * <html> — putting it on <html> would mean the root layout had to read the
 * session, which is what keeps the marketing page from prerendering. So the
 * root matches on `:has()` instead of on its own attribute. That matters
 * beyond the wrapper's own subtree: `color-scheme` and the page background are
 * the root's to paint, and without this a user whose explicit choice differs
 * from their OS would get a dark app inside a light scrollbar and a light
 * overscroll area.
 *
 * `color-scheme` comes along for the ride so form controls, scrollbars and the
 * browser's own UI match the page instead of staying stubbornly light.
 *
 * This is injected into <head> by the root layout rather than being imported as
 * a CSS file, so the variables are present before first paint and the server
 * can pick the scheme.
 */
export const themeCss = `
:root {
  color-scheme: light;
${paletteToCss(lightPalette, lightShadows)}
}

@media (prefers-color-scheme: dark) {
  :root:not(:has([data-theme="light"])) {
    color-scheme: dark;
${paletteToCss(darkPalette, darkShadows)}
  }
}

:root:has([data-theme="dark"]) {
  color-scheme: dark;
${paletteToCss(darkPalette, darkShadows)}
}

/* The root paints the page, so overscroll and the area behind short pages
   follow the scheme rather than staying default-white. The page is a shade
   deeper than the panels set on it. */
html,
body {
  background: var(--c-page);
}
`.trim();
