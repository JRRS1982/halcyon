// tests/e2e/category-picker.spec.ts
//
// The ledger's category picker: a panel from the foot of the screen on a
// phone, a popover from the row on anything wider, and in both the likely
// choices first. Layout and focus differ between engines, so every test runs
// on all three. Rows are seeded straight into the database.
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

const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1280, height: 800 };

const SPEND = "TESCO STORES 2222";
const PAY = "ACME LTD SALARY";

// A spending row and a money-in row, plus confirmed rows that filed TESCO
// under "Weekly shop" (the spending row's suggestion) and SHELL under "Fuel
// stop" (a recent pick that is not the suggestion).
async function seed(page: Page, db: PrismaClient) {
  await signIn(page);
  const user = await signedInUser(db);
  const account = await db.account.create({
    data: {
      userId: user.id,
      name: "Current Account",
      ...buildAccountData({ type: "CURRENT_ACCOUNT" }),
    },
  });
  const shop = await db.category.create({
    data: {
      userId: user.id,
      label: "Weekly shop",
      type: "EXPENSE",
      section: "VARIABLE",
    },
  });
  const fuel = await db.category.create({
    data: {
      userId: user.id,
      label: "Fuel stop",
      type: "EXPENSE",
      section: "VARIABLE",
    },
  });
  const row = (description: string, amount: number, day: string) => ({
    userId: user.id,
    accountId: account.id,
    date: new Date(`2026-03-${day}`),
    // Filed on the day it happened: the picker dates a suggestion by when the
    // row was saved.
    updatedAt: new Date(`2026-03-${day}`),
    amount,
    description,
  });
  await db.transaction.createMany({
    data: [
      { ...row("TESCO STORES 1111", -30, "01"), categoryId: shop.id },
      { ...row("SHELL GARAGE", -50, "02"), categoryId: fuel.id },
      row(SPEND, -42.5, "05"),
      row(PAY, 2500, "06"),
    ],
  });
}

const trigger = (page: Page, description: string) =>
  page
    .getByRole("row")
    .filter({ hasText: description })
    .getByRole("button", { name: /Uncategori[sz]ed/ });

// Painted, not merely laid out: the point at its centre belongs to it.
const isPainted = (el: HTMLElement | SVGElement) => {
  const r = el.getBoundingClientRect();
  const hit = document.elementFromPoint(
    r.left + r.width / 2,
    r.top + r.height / 2,
  );
  return hit !== null && el.contains(hit);
};

test.describe("Category picker on a phone", () => {
  test.use({ viewport: PHONE });

  test("opens as a panel sized for a thumb, and picking files the row and returns focus", async ({
    page,
    db,
  }) => {
    await seed(page, db);
    await page.goto("/transactions");
    const box = trigger(page, SPEND);
    await box.click();

    const panel = page.getByRole("dialog", {
      name: `Category for ${SPEND}`,
    });
    await expect(panel).toBeVisible();
    const search = panel.getByRole("combobox");
    await expect(search).toBeFocused();
    // Under 16px, iOS zooms the page into the field.
    await expect(search).toHaveCSS("font-size", "16px");
    for (const height of await panel
      .getByRole("option")
      .evaluateAll((els) => els.map((el) => el.getBoundingClientRect().height)))
      expect(height).toBeGreaterThanOrEqual(44);

    // Likely choices first: the suggestion leads.
    await expect(panel.getByRole("option").first()).toContainText(
      "Weekly shopFiled here last time (1 Mar)",
    );

    await search.fill("weekly");
    const match = panel.getByRole("option", { name: /Weekly shop/ });
    expect(await match.evaluate(isPainted)).toBe(true);
    await withServerAction(page, () => match.click());

    await expect(panel).toBeHidden();
    const filed = page
      .getByRole("row")
      .filter({ hasText: SPEND })
      .getByRole("button", { name: /Weekly shop/ });
    await expect(filed).toBeFocused();
  });

  test("stays above the on-screen keyboard", async ({ page, db }) => {
    // Playwright has no on-screen keyboard, so stand in for iOS's: the
    // layout viewport keeps its height and the visual one shrinks.
    await page.addInitScript(() => {
      const fake = new EventTarget();
      let height = window.innerHeight;
      Object.defineProperties(fake, {
        height: { get: () => height },
        offsetTop: { get: () => 0 },
      });
      Object.defineProperty(window, "visualViewport", { value: fake });
      Object.assign(window, {
        raiseKeyboard: (px: number) => {
          height = window.innerHeight - px;
          fake.dispatchEvent(new Event("resize"));
        },
      });
    });
    await seed(page, db);
    await page.goto("/transactions");
    await trigger(page, SPEND).click();
    const panel = page.getByRole("dialog");
    await expect(panel).toBeVisible();

    const KEYBOARD = 340;
    await page.evaluate(
      (px) =>
        (
          window as unknown as { raiseKeyboard: (px: number) => void }
        ).raiseKeyboard(px),
      KEYBOARD,
    );

    await expect
      .poll(async () => {
        const r = await panel.boundingBox();
        return r ? Math.round(r.y + r.height) : null;
      })
      .toBe(PHONE.height - KEYBOARD);
    const firstOption = panel.getByRole("option").first();
    const optionBox = await firstOption.boundingBox();
    expect((optionBox?.y ?? 0) + (optionBox?.height ?? 0)).toBeLessThanOrEqual(
      PHONE.height - KEYBOARD,
    );
  });

  for (const [how, dismiss] of [
    [
      "Cancel",
      (page: Page) => page.getByRole("button", { name: "Cancel" }).click(),
    ],
    [
      "a tap on the dimmed page",
      (page: Page) => page.mouse.click(PHONE.width / 2, 40),
    ],
    ["Escape", (page: Page) => page.keyboard.press("Escape")],
  ] as const) {
    test(`${how} closes it without filing, and focus returns to the row`, async ({
      page,
      db,
    }) => {
      await seed(page, db);
      await page.goto("/transactions");
      const box = trigger(page, SPEND);
      await box.click();
      await expect(page.getByRole("dialog")).toBeVisible();

      await dismiss(page);

      await expect(page.getByRole("dialog")).toBeHidden();
      await expect(box).toBeFocused();
      await expect(box).toHaveText(/Uncategori[sz]ed/);
    });
  }
});

test.describe("Category picker on a desktop", () => {
  test.use({ viewport: DESKTOP });

  const headings = (page: Page) =>
    page
      .getByTestId("combobox-popover")
      .getByRole("group")
      .evaluateAll((els) => els.map((el) => el.getAttribute("aria-label")));

  test("a spending row lists suggested, recent and expenses before income", async ({
    page,
    db,
  }) => {
    await seed(page, db);
    await page.goto("/transactions");
    await trigger(page, SPEND).click();

    const order = await headings(page);
    expect(order.slice(0, 2)).toEqual(["Suggested", "Recent"]);
    expect(order.findIndex((h) => h?.startsWith("Expenses"))).toBeLessThan(
      order.indexOf("Income"),
    );
    await expect(
      page.getByTestId("combobox-popover").getByRole("option").first(),
    ).toContainText("Weekly shop");
  });

  test("a money-in row lists income before expenses", async ({ page, db }) => {
    await seed(page, db);
    await page.goto("/transactions");
    await trigger(page, PAY).click();

    const order = await headings(page);
    expect(order.indexOf("Income")).toBeGreaterThanOrEqual(0);
    expect(order.indexOf("Income")).toBeLessThan(
      order.findIndex((h) => h?.startsWith("Expenses")),
    );
    expect(order).not.toContain("Recent");
  });

  test("a name that matches nothing offers one Create, which asks what it is", async ({
    page,
    db,
  }) => {
    await seed(page, db);
    await page.goto("/transactions");
    await trigger(page, SPEND).click();
    const popover = page.getByTestId("combobox-popover");

    await popover.getByRole("combobox").fill("Pet insurance");
    await expect(popover.getByRole("option")).toHaveCount(1);
    await popover.getByRole("option", { name: /Create/ }).click();
    await expect(
      popover.getByRole("button", { name: "Spending category" }),
    ).toBeFocused();
    await expect(
      popover.getByRole("button", { name: "Income category" }),
    ).toBeVisible();
  });
});
