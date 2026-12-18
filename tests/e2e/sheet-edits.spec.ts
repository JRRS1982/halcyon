// tests/e2e/sheet-edits.spec.ts
//
// What is typed into the budget and balance sheets is saved, however soon the
// next thing happens. Both sheets save half a second after the last keystroke,
// and the edit is on screen at once, so anything done inside that half second
// used to lose it in silence: a second edit to the same row replaced the
// first, and changing month or page cancelled the save.
//
// These journeys do the next thing straight away and read the database. The
// unit tests cover the sheets alone; only a browser shows that a save sent as
// the sheet is taken down still reaches the server.
//
// Both leave by changing month, which swaps the sheet at once. Leaving for
// another page takes the same path, but under `next dev` the next page takes
// longer than the delay to arrive, so a journey through it passes with or
// without the fix and would guard nothing.
//
// Server-action journeys ending in a Prisma write, so chromium-gated per the
// repo's browser-coverage rule. The row-height check at the foot of the file
// is a layout assertion and runs on every engine.

import type { Locator, Page } from "@playwright/test";
import { currentMonthRange } from "@/lib/budget/period";
import {
  balanceRow,
  expect,
  rowInput,
  signedInUser,
  signIn,
  test,
} from "./_helpers/fixtures";

/**
 * Focuses a cell and waits for the toolbar's "Delete row" to come alive, which
 * it only does once React has hydrated the sheet. Typing before that is not
 * seen by the sheet at all.
 */
async function focusCell(page: Page, cell: Locator): Promise<void> {
  const deleteRow = page.getByRole("button", { name: /delete row/i });
  await expect(async () => {
    await cell.click();
    await expect(deleteRow).toBeEnabled({ timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
}

const budgetCells = (page: Page, name: string) => {
  const inputs = page
    .getByRole("table", { name: "Budget" })
    .getByRole("row")
    .filter({ has: rowInput(page, name) })
    .locator("input");
  return { name: inputs.nth(0), budget: inputs.nth(1) };
};

test.describe("sheet edits made just before leaving", () => {
  test.beforeEach(({ browserName }) => {
    test.skip(
      browserName !== "chromium",
      "Server-action journey: the same server code through three engines tests it three times.",
    );
  });

  test("a rename and a budget typed just before changing month are both saved", async ({
    page,
    db,
  }) => {
    await signIn(page);
    const user = await signedInUser(db);
    await page.goto("/budget");
    const groceries = budgetCells(page, "Groceries");
    await focusCell(page, groceries.name);

    await groceries.name.fill("Food shop");
    // Found by its new name: the row is looked up by what its name cell holds.
    await budgetCells(page, "Food shop").budget.fill("900");
    await page.getByRole("button", { name: "Next month" }).click();
    await expect(page).toHaveURL(/ym=/);

    // The row belongs to the month it was typed in, the one just left.
    await expect
      .poll(async () => {
        const row = await db.budgetItem.findFirst({
          where: {
            label: "Food shop",
            period: {
              userId: user.id,
              startDate: currentMonthRange().startDate,
            },
          },
        });
        return row && Number(row.budget);
      })
      .toBe(900);
  });

  test("a balance typed with a comma just before changing month is saved whole, to that month", async ({
    page,
    db,
  }) => {
    await signIn(page);
    const user = await signedInUser(db);
    await page.goto("/balance");
    const value = balanceRow(page, "Current Account").locator("input").first();
    await focusCell(page, value);

    await value.fill("1,250");
    await page.getByRole("button", { name: "Previous month" }).click();
    await expect(page).toHaveURL(/ym=/);

    await expect
      .poll(async () =>
        (
          await db.balanceItem.findMany({
            where: { deletedAt: null, period: { userId: user.id } },
            select: { value: true, period: { select: { startDate: true } } },
          })
        ).map((item) => [Number(item.value), item.period.startDate]),
      )
      .toEqual([[1250, currentMonthRange().startDate]]);
  });
});

// A row with a budget carries a progress bar under its "vs budget" figure, and
// a row without one used to leave that space out, so typing a first budget
// made the row taller and pushed down everything beneath it. Every row is
// measured, since the section's subtotal row grew with it.
for (const width of [1280, 390]) {
  test(`no budget row changes height as a first budget is typed and saved, at ${width}px`, async ({
    page,
    db,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await signIn(page);
    const user = await signedInUser(db);
    await page.goto("/budget");
    const rows = page.getByRole("table", { name: "Budget" }).getByRole("row");
    const heights = () =>
      rows.evaluateAll((all) =>
        all.map((row) => row.getBoundingClientRect().height),
      );
    const { budget } = budgetCells(page, "Groceries");
    await expect(budget).toBeVisible();
    // To a twentieth of a pixel: engines round sub-pixel sizes slightly
    // differently between layouts, and a real shift is whole pixels.
    const unmoved = (await heights()).map((height) =>
      expect.closeTo(height, 1),
    );

    await focusCell(page, budget);
    expect(await heights(), "focused").toEqual(unmoved);

    await budget.pressSequentially("900");
    expect(await heights(), "typed").toEqual(unmoved);

    await expect
      .poll(async () => {
        const row = await db.budgetItem.findFirst({
          where: { label: "Groceries", period: { userId: user.id } },
        });
        return row && Number(row.budget);
      })
      .toBe(900);
    await budget.blur();
    await expect(page.getByText(/^Saved /)).toBeVisible();
    expect(await heights(), "saved").toEqual(unmoved);
  });
}
