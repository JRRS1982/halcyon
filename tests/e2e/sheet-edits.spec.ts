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
// repo's browser-coverage rule. The check at the foot of the file that no row
// or column moves is a layout assertion and runs on every engine.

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

// Typing a first budget into a row used to move the sheet two ways. A row with
// a budget carries a progress bar under its "vs budget" figure, and a row
// without one left that space out, so the row grew taller and its section's
// subtotal row with it. And "vs budget" was only as wide as a bare amount, so
// the first "£1,250 under" widened it and slid the columns either side.
//
// Every row's height and every column's edges are measured. The phone's amount
// columns are narrower, to fit three on a 360px screen, so the budget typed
// there is one they hold.
for (const [width, typed] of [
  [1280, "1250"],
  [390, "900"],
] as const) {
  test(`no budget row or column moves as a first budget is typed and saved, at ${width}px`, async ({
    page,
    db,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await signIn(page);
    const user = await signedInUser(db);
    await page.goto("/budget");
    const sheet = page.getByRole("table", { name: "Budget" });
    const layout = async () => ({
      rowHeights: await sheet
        .getByRole("row")
        .evaluateAll((rows) =>
          rows.map((row) => row.getBoundingClientRect().height),
        ),
      columnEdges: await sheet.getByRole("columnheader").evaluateAll((heads) =>
        heads.flatMap((head) => {
          const box = head.getBoundingClientRect();
          return [box.left, box.right];
        }),
      ),
    });
    const { budget } = budgetCells(page, "Groceries");
    await expect(budget).toBeVisible();
    const before = await layout();
    // To a twentieth of a pixel: engines round sub-pixel sizes slightly
    // differently between layouts, and a real shift is whole pixels.
    const unmoved = {
      rowHeights: before.rowHeights.map((height) => expect.closeTo(height, 1)),
      columnEdges: before.columnEdges.map((edge) => expect.closeTo(edge, 1)),
    };

    await focusCell(page, budget);
    expect(await layout(), "focused").toEqual(unmoved);

    await budget.pressSequentially(typed);
    expect(await layout(), "typed").toEqual(unmoved);

    await expect
      .poll(async () => {
        const row = await db.budgetItem.findFirst({
          where: { label: "Groceries", period: { userId: user.id } },
        });
        return row && Number(row.budget);
      })
      .toBe(Number(typed));
    await budget.blur();
    await expect(page.getByText(/^Saved /)).toBeVisible();
    expect(await layout(), "saved").toEqual(unmoved);
  });
}
