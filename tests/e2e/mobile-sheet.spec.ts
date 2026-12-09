// tests/e2e/mobile-sheet.spec.ts
//
// The budget and balance sheets are fixed-column grids that used to be clipped
// by `overflow: hidden` on a phone — the amount columns were simply
// unreachable. The columns now narrow enough that all three fit an ordinary
// phone, and below the row's floor the sheet pans with the label column pinned
// left. Only a real viewport can tell us either of those worked.
import type { Page } from "@playwright/test";
import {
  expect,
  openAccountCard,
  signIn,
  test,
  withServerAction,
} from "./_helpers/fixtures";

const PHONE = { width: 390, height: 844 };
// Narrower than the row's 320px floor plus the page's gutters, so the sheet
// still has somewhere to pan to.
const NARROW_PHONE = { width: 320, height: 720 };

// The budget's four add buttons became one "+ Add" whose drawer picks the
// kind, so adding a row is open → choose → confirm rather than a single click.
//
// The open is retried like fixtures' openAddDrawer and mobile-nav's openMenu:
// the sheet is server-rendered, so the button is clickable before React
// attaches its handler and the first click is swallowed with no error. The
// confirm is barriered because it fires ensurePeriodForMonth and then
// createItem, and these tests measure the row the server sends back.
async function addExpenseRow(page: Page) {
  const drawer = page.locator('[aria-label="Add a budget row"]');
  await expect(async () => {
    if (!(await drawer.isVisible())) {
      await page.getByRole("button", { name: "+ Add" }).click();
    }
    await expect(drawer).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
  // Expense is the drawer's default section, so its sections are already on
  // screen. The drawer collects the name and amount before creating the row.
  await drawer.getByRole("button", { name: "Fixed", exact: true }).click();
  await drawer.getByLabel("Name").fill("A row to measure");
  await drawer.getByLabel("Amount").fill("0");
  await withServerAction(page, () =>
    drawer.getByRole("button", { name: "Add", exact: true }).click(),
  );
}

test.describe("Sheets on a phone", () => {
  test.use({ viewport: PHONE });

  test("the whole budget sheet fits the viewport, Actual included", async ({
    page,
  }) => {
    await signIn(page);
    await page.goto("/budget");

    // Add a row so the sheet has an item to measure against.
    await addExpenseRow(page);

    const sheet = page.locator("[data-sheet-scroller]");
    await expect(sheet).toBeVisible();

    // Nothing to pan to: the three columns are the container's full width.
    const { scrollWidth, clientWidth } = await sheet.evaluate((el) => ({
      scrollWidth: el.scrollWidth,
      clientWidth: el.clientWidth,
    }));
    expect(scrollWidth).toBe(clientWidth);

    // The rightmost column is the one that used to sit off-screen, so measure
    // it rather than trusting the container's own width.
    const actual = page.getByText("Actual", { exact: true }).first();
    const box = await actual.boundingBox();
    expect(box).not.toBeNull();
    expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(PHONE.width);
  });

  test("row tools stay out of the toolbar until a row is focused", async ({
    page,
  }) => {
    await signIn(page);
    await page.goto("/budget");

    // At rest the delete tool would only ever be disabled, so on a phone it
    // is not in the toolbar at all.
    const deleteRow = page.getByRole("button", { name: /delete row/i });
    await expect(deleteRow).toBeHidden();

    // Adding a row focuses it, and the row-scoped tools appear with it.
    await addExpenseRow(page);
    await expect(deleteRow).toBeVisible();
  });

  // The balance sheet's row-scoped toolbar (BalanceSheet.tsx) used to grow two
  // selects once a row was focused — "Account type" and "Move to section" —
  // wide enough to be exactly the kind of toolbar growth that reintroduced
  // horizontal overflow before. Account-terms (Task 7) moved both into
  // AccountCard, reached by clicking the row's name, so the toolbar itself no
  // longer grows; what needs the same check now is the card's own bottom
  // sheet, which carries those same fields full-width on a phone.
  test("opening a balance sheet row's card on a phone doesn't overflow the viewport", async ({
    page,
  }) => {
    await signIn(page);
    await page.goto("/balance");

    // Provisioning seeds default accounts (onboarding/defaults.ts), so the
    // sheet always has a named row to open without needing to add one first.
    await openAccountCard(page, "Current Account");

    const overflows = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(overflows).toBe(false);
  });

  test("the page itself never scrolls horizontally", async ({ page }) => {
    await signIn(page);

    for (const path of [
      "/budget",
      "/balance",
      "/dashboard",
      "/settings",
      "/transactions",
      "/guide",
    ]) {
      await page.goto(path);
      const overflows = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth,
      );
      expect(overflows, `${path} overflows the viewport`).toBe(false);
    }
  });
});

// The month stepper's four controls each took an equal share of the row, and
// at 360px their content was wider than the row: the arrows squeezed below the
// 44px touch minimum and ▶ ran off the toolbar's edge.
test.describe("The month stepper on a small phone", () => {
  test.use({ viewport: { width: 360, height: 780 } });

  test("fits its row with both arrows at full touch width", async ({
    page,
  }) => {
    await signIn(page);

    for (const path of ["/budget", "/balance"]) {
      await page.goto(path);
      const previous = page.getByRole("button", { name: "Previous month" });
      const next = page.getByRole("button", { name: "Next month" });

      const spill = await next.evaluate((button) => {
        const row = button.parentElement?.parentElement;
        if (!row) throw new Error("stepper is not in a toolbar row");
        return (
          button.getBoundingClientRect().right -
          row.getBoundingClientRect().right
        );
      });
      expect(spill, `${path} stepper spills its row`).toBeLessThanOrEqual(0);

      for (const arrow of [previous, next]) {
        const box = await arrow.boundingBox();
        expect(box?.width, `${path} arrow width`).toBeGreaterThanOrEqual(44);
      }
    }
  });

  // The picker is 280px wide and opens under the month label, which starts
  // well past the middle of a 360px screen — so it has to slide back left.
  test("opens the month picker inside the screen", async ({ page }) => {
    await signIn(page);
    await page.goto("/budget");

    const picker = page.getByRole("group", { name: "Pick period" });
    // Retried: the toolbar is server-rendered, so a click can land before
    // React attaches the handler (see addExpenseRow).
    await expect(async () => {
      if (!(await picker.isVisible())) {
        await page.getByRole("button", { name: /▾$/ }).click();
      }
      await expect(picker).toBeVisible({ timeout: 1_000 });
    }).toPass({ timeout: 15_000 });

    const box = await picker.boundingBox();
    expect(box?.x).toBeGreaterThanOrEqual(0);
    expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(360);
  });
});

test.describe("Sheets on a viewport narrower than the row floor", () => {
  test.use({ viewport: NARROW_PHONE });

  test("the budget sheet pans horizontally with the category column pinned", async ({
    page,
  }) => {
    await signIn(page);
    await page.goto("/budget");
    await addExpenseRow(page);

    const sheet = page.locator("[data-sheet-scroller]");
    const { scrollWidth, clientWidth } = await sheet.evaluate((el) => ({
      scrollWidth: el.scrollWidth,
      clientWidth: el.clientWidth,
    }));
    expect(scrollWidth).toBeGreaterThan(clientWidth);

    // The category header stays put while the amounts scroll under it.
    const category = page.getByText("Category", { exact: true }).first();
    const before = await category.boundingBox();
    await sheet.evaluate((el) => {
      el.scrollLeft = el.scrollWidth;
    });
    const after = await category.boundingBox();
    expect(after?.x).toBeCloseTo(before?.x ?? 0, 0);
  });
});
