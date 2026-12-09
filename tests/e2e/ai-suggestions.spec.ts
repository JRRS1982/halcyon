import type { Page } from "@playwright/test";
import {
  ensureTransactionsEnabled,
  expect,
  importCsv,
  signIn,
  test,
  withServerAction,
} from "./_helpers/fixtures";

// AI category suggestions against the mock server's /v1/messages, which files
// "greggs" under Takeaways & Fast Food and finds no fit for anything else.
// The journeys: an opted-in import pencils an AI suggestion; once approved,
// memory answers the next import without asking the AI; switched off, nothing
// is sent.

const MOCK = "http://localhost:54321";

const aiCalls = async (page: Page): Promise<number> =>
  (await (await page.request.get(`${MOCK}/_ai/calls`)).json()).calls;

async function switchAi(page: Page, on: boolean): Promise<void> {
  await page.goto("/settings");
  const toggle = page.getByRole("checkbox", {
    name: "Suggest categories with AI",
  });
  if ((await toggle.isChecked()) === on) return;
  await withServerAction(page, () => toggle.setChecked(on, { force: true }));
  await expect(toggle).toBeChecked({ checked: on });
}

async function importRows(page: Page, csv: string, account: string) {
  await page.goto("/transactions");
  await importCsv(page, csv);
  const accountSelect = page
    .locator("select")
    .filter({ has: page.locator("option", { hasText: "New account" }) });
  if (await accountSelect.locator("option", { hasText: account }).count()) {
    await accountSelect.selectOption({ label: account });
  } else {
    await accountSelect.selectOption("__new__");
    await page.getByPlaceholder("e.g. Current account").fill(account);
  }
  await withServerAction(page, () =>
    page.getByRole("button", { name: /^Import \d+ transactions?/ }).click(),
  );
  await expect(page.getByText(/Imported \d+/)).toBeVisible();
}

test.describe("AI category suggestions", () => {
  test.beforeEach(async ({ browserName, page }) => {
    test.skip(browserName !== "chromium", "journey runs on chromium only");
    await page.request.delete(`${MOCK}/_ai/calls`);
  });

  test("an opted-in import pencils an AI suggestion, and memory takes over once it is approved", async ({
    page,
  }) => {
    await signIn(page);
    await ensureTransactionsEnabled(page);
    await switchAi(page, true);

    await importRows(
      page,
      "date,description,amount\n05/03/2026,GREGGS 1234,-3.20\n06/03/2026,UNKNOWN LTD,-9.99\n",
      "AI current",
    );

    await expect(
      page.getByText("1 row suggested by AI. No fit for 1 merchant."),
    ).toBeVisible();
    const greggs = page.locator("tr", { hasText: "GREGGS 1234" });
    await expect(greggs.getByText("AI", { exact: true })).toBeVisible();
    await expect(greggs).toContainText("Takeaways & Fast Food");
    expect(await aiCalls(page)).toBe(1);

    await withServerAction(page, () =>
      greggs
        .getByRole("button", { name: "Approve the category for GREGGS 1234" })
        .click(),
    );

    await importRows(
      page,
      "date,description,amount\n09/03/2026,GREGGS 5678,-2.80\n",
      "AI current",
    );

    const second = page.locator("tr", { hasText: "GREGGS 5678" });
    await expect(second).toContainText("Takeaways & Fast Food");
    await expect(second.getByText("AI", { exact: true })).toHaveCount(0);
    expect(await aiCalls(page)).toBe(1);
  });

  test("with the switch off, an import sends nothing", async ({ page }) => {
    await signIn(page);
    await ensureTransactionsEnabled(page);
    await switchAi(page, false);

    await importRows(
      page,
      "date,description,amount\n05/03/2026,GREGGS 1234,-3.20\n",
      "AI current",
    );

    const greggs = page.locator("tr", { hasText: "GREGGS 1234" });
    await expect(greggs).toBeVisible();
    await expect(greggs.getByText("AI", { exact: true })).toHaveCount(0);
    expect(await aiCalls(page)).toBe(0);
  });
});
