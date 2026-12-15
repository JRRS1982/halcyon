// PROTOTYPE — throwaway (prototype/expand-details). Full-page shots of each
// variant with Details on, light and dark, desktop (1440) and phone (390),
// plus a desktop-light baseline with Details off. Needs `pnpm
// prototype:expand-details` running. Usage: node capture.mjs <out-dir>
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "@playwright/test";

const BASE = process.env.PROTO_URL ?? "http://localhost:3291";
const out = process.argv[2];
if (!out) throw new Error("Usage: node capture.mjs <out-dir>");
mkdirSync(out, { recursive: true });

const browser = await chromium.launch();
const signInContext = await browser.newContext();
const signInPage = await signInContext.newPage();
await signInPage.goto(`${BASE}/sign-in`);
await signInPage.fill("input[name='email']", "test@example.com");
await signInPage.fill("input[name='password']", "e2e-password-123");
await signInPage.getByRole("button", { name: "Sign in" }).click();
await signInPage.waitForURL(/\/(transactions|dashboard|budget)/);
const storageState = await signInContext.storageState();
await signInContext.close();

const SIZES = {
  desktop: { width: 1440, height: 900 },
  phone: { width: 390, height: 844 },
};

async function shoot(name, query, scheme, size) {
  const context = await browser.newContext({
    storageState,
    colorScheme: scheme,
    reducedMotion: "reduce",
    viewport: SIZES[size],
    deviceScaleFactor: size === "phone" ? 2 : 1,
  });
  const page = await context.newPage();
  await page.goto(`${BASE}/transactions?${query}`);
  await page.locator("[data-ledger-scroller]").waitFor();
  // The floating switcher would sit over a row in a full-page shot.
  await page.addStyleTag({
    content: "[data-prototype-switcher] { display: none !important; }",
  });
  await page.waitForTimeout(800);
  const path = join(out, `${name}.png`);
  await page.screenshot({ path, fullPage: true });
  await context.close();
  console.log(path);
}

await shoot(
  "baseline-details-off-light-desktop",
  "variant=1",
  "light",
  "desktop",
);
for (const variant of ["1", "2", "3"]) {
  for (const scheme of ["light", "dark"]) {
    for (const size of ["desktop", "phone"]) {
      await shoot(
        `v${variant}-details-on-${scheme}-${size}`,
        `variant=${variant}&details=1`,
        scheme,
        size,
      );
    }
  }
}
await browser.close();
