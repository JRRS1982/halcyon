// tests/e2e/import-balance.spec.ts
//
// An import ends on a step asking for the account's balance in the month the
// statement ran to, so Balance does not go stale behind the ledger. The
// journey ends in Prisma writes, so it runs on chromium only; the step's fit
// on a phone and where keyboard focus goes are layout and focus order, and run
// on every engine.
import type { Page } from "@playwright/test";
import {
  balanceRow,
  ensureTransactionsEnabled,
  expect,
  importCsv,
  signedInUser,
  signIn,
  test,
  withServerAction,
} from "./_helpers/fixtures";

const ACCOUNT = "E2E Current";
const PHONE = { width: 390, height: 844 };

// Both rows are in March 2026: a past month, so the step names the same month
// whenever this runs.
const statement = (description: string) =>
  `date,description,amount\n05/03/2026,${description},-7.50\n28/03/2026,${description} again,-12.00\n`;

const step = (page: Page) =>
  page.getByRole("dialog", {
    name: `Update the March 2026 balance for ${ACCOUNT}`,
  });

async function importStatement(page: Page, description: string) {
  await page.goto("/transactions");
  await importCsv(page, statement(description));
  const accountSelect = page
    .locator("select")
    .filter({ has: page.locator("option", { hasText: "New account" }) });
  if (await accountSelect.locator("option", { hasText: ACCOUNT }).count()) {
    await accountSelect.selectOption({ label: ACCOUNT });
  } else {
    await accountSelect.selectOption("__new__");
    await page.getByPlaceholder("e.g. Current account").fill(ACCOUNT);
  }
  await withServerAction(page, () =>
    page.getByRole("button", { name: /^Import 2 transactions/ }).click(),
  );
  await expect(step(page)).toBeVisible();
}

test.describe("Balance after an import", () => {
  test("an import asks for the account's balance, and Balance shows it for that month", async ({
    browserName,
    page,
    db,
  }) => {
    test.skip(browserName !== "chromium", "journey runs on chromium only");
    await signIn(page);
    await ensureTransactionsEnabled(page);
    const user = await signedInUser(db);

    // The account is created by this import, and the step still asks about it.
    await importStatement(page, "Coffee");
    await expect(
      step(page).getByText(`Imported 2 into ${ACCOUNT}.`),
    ).toBeVisible();
    await expect(step(page).getByLabel("Balance")).toHaveValue("");

    await step(page).getByLabel("Balance").fill("£1,250.50");
    await withServerAction(page, () =>
      step(page).getByRole("button", { name: "Save" }).click(),
    );
    await expect(
      page.getByText(`March 2026 balance saved for ${ACCOUNT}.`),
    ).toBeVisible();
    await expect(step(page)).toBeHidden();

    const marchValues = () =>
      db.balanceItem.findMany({
        where: {
          deletedAt: null,
          account: { userId: user.id, name: ACCOUNT },
          period: { startDate: new Date("2026-03-01T00:00:00.000Z") },
        },
        select: { value: true },
      });
    expect((await marchValues()).map((row) => Number(row.value))).toEqual([
      1250.5,
    ]);

    // Balance shows it under March, in the user's number format (no pence).
    await page.goto("/balance?ym=2026-03");
    await expect(
      balanceRow(page, ACCOUNT).locator('input[inputmode="decimal"]'),
    ).toHaveValue("£1,251");

    // A second March statement finds that value and shows it; declining
    // leaves it as it was.
    await importStatement(page, "Lunch");
    await expect(step(page).getByLabel("Balance")).toHaveValue("1,250.50");
    await expect(
      step(page).getByText(
        "March 2026 already has £1,251 recorded. Saving replaces it.",
      ),
    ).toBeVisible();
    await step(page).getByRole("button", { name: "Not now" }).click();
    await expect(step(page)).toBeHidden();
    expect((await marchValues()).map((row) => Number(row.value))).toEqual([
      1250.5,
    ]);
    await expect(page.locator("tr", { hasText: "Lunch again" })).toHaveCount(1);
  });
});

test.describe("The balance step on a phone", () => {
  test.use({ viewport: PHONE });

  test("fits the screen, takes keyboard focus, keeps it inside, and hands it back", async ({
    page,
  }) => {
    // Transactions are on for a new account, and the check for it looks for
    // a masthead link a phone keeps in its menu.
    await signIn(page);
    await importStatement(page, "Coffee");

    const field = step(page).getByLabel("Balance");
    const notNow = step(page).getByRole("button", { name: "Not now" });
    const save = step(page).getByRole("button", { name: "Save" });
    await expect(field).toBeFocused();

    // Nothing inside the step sticks out past its edge, and the step and both
    // of its actions sit inside the screen.
    const fits = await step(page).evaluate(
      (el) => el.scrollWidth <= el.clientWidth,
    );
    expect(fits, "step content wider than the step").toBe(true);
    for (const part of [step(page), notNow, save]) {
      const box = await part.boundingBox();
      if (!box) throw new Error("a part of the step has no box");
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(PHONE.width + 1);
      expect(box.y + box.height).toBeLessThanOrEqual(PHONE.height + 1);
    }
    const { scrollWidth, clientWidth } = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    }));
    expect(scrollWidth).toBeLessThanOrEqual(clientWidth);

    // The step is modal: focus cycles through its own three stops.
    await save.focus();
    await page.keyboard.press("Tab");
    await expect(field).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expect(save).toBeFocused();

    // Esc closes it, and focus returns to the control that started the import.
    await page.keyboard.press("Escape");
    await expect(step(page)).toBeHidden();
    await expect(page.getByLabel("Import statement")).toBeFocused();
  });
});
