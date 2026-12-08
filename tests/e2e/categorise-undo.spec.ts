// tests/e2e/categorise-undo.spec.ts
//
// Categorising a ledger row says so in the corner, with an Undo, and under
// "Uncategorised only" the row stays where it was instead of vanishing. The
// journeys end in Prisma writes, so they run on chromium only; the phone
// layout check asserts on layout and runs on every engine.
import type { Page } from "@playwright/test";
import type { PrismaClient } from "@prisma/client";
import { buildAccountData } from "@/lib/accounts/creation";
import {
  expect,
  signedInUser,
  signIn,
  test,
  withServerAction,
} from "./_helpers/fixtures";

const SHOP = "TESCO STORES 3021";
const COFFEE = "PRET A MANGER";

// Two uncategorised rows in a fresh account.
async function seedRows(page: Page, db: PrismaClient) {
  await signIn(page);
  const user = await signedInUser(db);
  const account = await db.account.create({
    data: {
      userId: user.id,
      name: "Current Account",
      ...buildAccountData({ type: "CURRENT_ACCOUNT" }),
    },
  });
  await db.transaction.createMany({
    data: [
      {
        userId: user.id,
        accountId: account.id,
        date: new Date("2026-11-28"),
        amount: -64.2,
        description: SHOP,
      },
      {
        userId: user.id,
        accountId: account.id,
        date: new Date("2026-11-27"),
        amount: -7.85,
        description: COFFEE,
      },
    ],
  });
}

const ledgerRow = (page: Page, description: string) =>
  page.locator("[data-ledger-scroller] tr", { hasText: description });

// Files a row under Groceries from its own category box: typed, then Enter,
// which commits the first match.
async function fileAsGroceries(page: Page, description: string) {
  await ledgerRow(page, description)
    .getByRole("button", { name: /Uncategorised/ })
    .click();
  const search = page.getByPlaceholder("Search or create…");
  await search.fill("Groceries");
  await withServerAction(page, () => search.press("Enter"));
}

const notice = (page: Page) => page.getByRole("status");

test.describe("Undo after categorising", () => {
  test.beforeEach(({ browserName }) => {
    test.skip(browserName !== "chromium", "journey runs on chromium only");
  });

  test("the row stays under Uncategorised only, and Undo puts it back", async ({
    page,
    db,
  }) => {
    await seedRows(page, db);
    await page.goto("/transactions?uncat=1");

    await fileAsGroceries(page, SHOP);

    await expect(notice(page)).toContainText(`${SHOP} → Groceries`);
    // The refreshed page no longer lists it, and it is still on screen.
    await expect(ledgerRow(page, SHOP)).toHaveCount(1);
    await expect(ledgerRow(page, COFFEE)).toHaveCount(1);

    await withServerAction(page, () =>
      page.getByRole("button", { name: "Undo", exact: true }).click(),
    );
    await expect(notice(page)).toContainText(
      "Undone. The row is back as it was.",
    );

    await page.reload();
    await expect(ledgerRow(page, SHOP)).toHaveCount(1);
    await expect(
      ledgerRow(page, SHOP).getByRole("button", { name: /Uncategorised/ }),
    ).toBeVisible();
  });

  // Keep is the quiet way out: it accepts the change and closes the message
  // at once, rather than waiting out the countdown.
  test("Keep closes the message and leaves the change in place", async ({
    page,
    db,
  }) => {
    await seedRows(page, db);
    await page.goto("/transactions?uncat=1");
    await fileAsGroceries(page, SHOP);
    await expect(notice(page)).toContainText(`${SHOP} → Groceries`);

    await page
      .getByRole("button", { name: `Keep ${SHOP} as Groceries` })
      .click();
    await expect(notice(page)).toBeEmpty();
    await expect(notice(page)).toBeAttached();
    // Focus goes back to the row it changed, not to the page.
    await expect(
      ledgerRow(page, SHOP).getByRole("button", { name: /Groceries/ }),
    ).toBeFocused();

    await page.goto("/transactions");
    await expect(
      ledgerRow(page, SHOP).getByRole("button", { name: /Groceries/ }),
    ).toBeVisible();
  });

  test("Ctrl/Cmd+Z undoes while the message is showing", async ({
    page,
    db,
  }) => {
    await seedRows(page, db);
    await page.goto("/transactions?uncat=1");
    await fileAsGroceries(page, SHOP);
    await expect(notice(page)).toContainText(`${SHOP} → Groceries`);

    await withServerAction(page, () => page.keyboard.press("ControlOrMeta+z"));
    await expect(notice(page)).toContainText("Undone.");

    await page.reload();
    await expect(
      ledgerRow(page, SHOP).getByRole("button", { name: /Uncategorised/ }),
    ).toBeVisible();
  });

  test("the kept row goes once the view changes", async ({ page, db }) => {
    await seedRows(page, db);
    await page.goto("/transactions?uncat=1");
    await fileAsGroceries(page, SHOP);
    await expect(ledgerRow(page, SHOP)).toHaveCount(1);

    await page.reload();

    await expect(ledgerRow(page, COFFEE)).toHaveCount(1);
    await expect(ledgerRow(page, SHOP)).toHaveCount(0);
  });
});

test.describe("Undo message on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("sits full width inside the gutter at the bottom, with no sideways scroll", async ({
    page,
    db,
  }) => {
    await seedRows(page, db);
    await page.goto("/transactions?uncat=1");
    await fileAsGroceries(page, SHOP);

    const toast = page.locator("[data-ledger-notice]");
    await expect(toast).toContainText(`${SHOP} → Groceries`);
    const box = await toast.boundingBox();
    if (!box) throw new Error("the message has no box");
    expect(box.x).toBeGreaterThanOrEqual(16 - 1);
    expect(box.x + box.width).toBeLessThanOrEqual(390 - 16 + 1);
    expect(box.width).toBeGreaterThan(390 - 2 * 16 - 2);
    expect(box.y + box.height).toBeLessThanOrEqual(844 - 16 + 1);

    // Keep looks lighter than Undo but is as easy to hit.
    const undo = await page
      .getByRole("button", { name: "Undo", exact: true })
      .boundingBox();
    const keep = await page
      .getByRole("button", { name: /^Keep / })
      .boundingBox();
    expect(keep?.height).toBeCloseTo(undo?.height ?? 0, 0);

    const { scrollWidth, clientWidth } = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    }));
    expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
  });
});
