import { buildAccountData } from "@/lib/accounts/creation";
import {
  ensureTransactionsEnabled,
  expect,
  fillDate,
  importCsv,
  signedInUser,
  signIn,
  test,
  withServerAction,
} from "./_helpers/fixtures";

// Regression: categorising a row while the "Uncategorised only" filter is on
// must keep the filtered view. The bug was that setTransactionCategory's
// revalidatePath re-rendered the page server-side with the *unfiltered* first
// page, and the ledger's re-sync effect adopted it wholesale, flashing every
// categorised row back in. The row just categorised stays on screen (so its
// Undo is in reach) until the view changes; then it is gone.

test.describe("ledger uncategorized filter", () => {
  test.beforeEach(({ browserName }) => {
    test.skip(browserName !== "chromium", "journey runs on chromium only");
  });

  test("categorising under the filter keeps the categorised row hidden", async ({
    page,
  }) => {
    const token = `${Date.now()}`;
    const account = `Filt-${token}`;
    const descA = `A-${token}`;
    const descB = `B-${token}`;
    const category = `FiltCat-${token}`;

    await signIn(page);

    await ensureTransactionsEnabled(page);

    // Import two uncategorised rows into a fresh account.
    await page.goto("/transactions");
    const csv = `date,description,amount\n05/03/2026,${descA},-7.50\n06/03/2026,${descB},-3.25\n`;
    await importCsv(page, csv);
    const accountSelect = page
      .locator("select")
      .filter({ has: page.locator("option", { hasText: "New account" }) });
    await accountSelect.selectOption("__new__");
    await page.getByPlaceholder("e.g. Current account").fill(account);
    await page.getByRole("button", { name: /Import 2 transaction/ }).click();
    await expect(page.getByText(/Imported 2/)).toBeVisible();

    // Reload so the import panel's preview table is gone — only the ledger
    // table remains, so the row locators below are unambiguous.
    await page.goto("/transactions");

    // Turn on the "Uncategorised only" filter — both rows are still
    // uncategorised. It lives in the filter drawer, not the toolbar.
    await page.getByRole("button", { name: "Filters", exact: true }).click();
    await page
      .getByRole("checkbox", { name: "Uncategorised only" })
      .check({ force: true });
    await page.getByRole("button", { name: "Apply" }).click();
    const rowA = page.locator("tr", { hasText: descA });
    const rowB = page.locator("tr", { hasText: descB });
    await expect(rowA).toHaveCount(1);
    await expect(rowB).toHaveCount(1);

    // Categorise row A (create + assign).
    await rowA.getByRole("button", { name: /Uncategorised/ }).click();
    await page.getByPlaceholder("Search or create…").fill(category);
    await page.getByRole("option", { name: /Create/ }).click();
    await withServerAction(page, () =>
      page.getByRole("button", { name: "Spending category" }).click(),
    );

    // Once the write has answered, A is kept where it was and B remains —
    // the filter survives the re-render. Reloading lets A go.
    await expect(rowB).toHaveCount(1);
    await expect(rowA).toHaveCount(1);
    await page.reload();
    await expect(rowB).toHaveCount(1);
    await expect(rowA).toHaveCount(0);
  });
});

// The filter drawer, end to end: the date range and amount bounds must survive
// the round trip through the URL and the server render, and the chip that
// reports a filter must be the thing that clears it.
test.describe("ledger filter drawer", () => {
  test.beforeEach(({ browserName }) => {
    test.skip(browserName !== "chromium", "journey runs on chromium only");
  });

  test("a date range and an amount bound narrow the ledger, and chips undo them", async ({
    page,
  }) => {
    const token = `${Date.now()}`;
    const account = `Drawer-${token}`;
    const janSmall = `JanSmall-${token}`;
    const junBig = `JunBig-${token}`;

    await signIn(page);
    await ensureTransactionsEnabled(page);

    await page.goto("/transactions");
    const csv = `date,description,amount\n10/01/2026,${janSmall},-12.00\n10/06/2026,${junBig},-900.00\n`;
    await importCsv(page, csv);
    const accountSelect = page
      .locator("select")
      .filter({ has: page.locator("option", { hasText: "New account" }) });
    await accountSelect.selectOption("__new__");
    await page.getByPlaceholder("e.g. Current account").fill(account);
    await page.getByRole("button", { name: /Import 2 transaction/ }).click();
    await expect(page.getByText(/Imported 2/)).toBeVisible();

    // Reload so only the ledger table remains — the import preview is gone.
    await page.goto("/transactions");
    const smallRow = page.locator("tr", { hasText: janSmall });
    const bigRow = page.locator("tr", { hasText: junBig });
    await expect(smallRow).toHaveCount(1);
    await expect(bigRow).toHaveCount(1);

    // A first-quarter date range keeps only the January row.
    await page.getByRole("button", { name: "Filters", exact: true }).click();
    await fillDate(page, "From", "2026-01-01");
    await fillDate(page, "To", "2026-03-31");
    await page.getByRole("button", { name: "Apply" }).click();

    await expect(smallRow).toHaveCount(1);
    await expect(bigRow).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Filters (1 active)" }),
    ).toBeVisible();

    // Clearing via the chip restores both rows.
    await page
      .getByRole("button", { name: "Remove filter: 1 Jan – 31 Mar 2026" })
      .click();
    await expect(bigRow).toHaveCount(1);
    await expect(
      page.getByRole("button", { name: "Filters", exact: true }),
    ).toBeVisible();

    // Amounts match on magnitude, so a lower bound of 100 keeps the −900 row
    // and drops the −12 one.
    await page.getByRole("button", { name: "Filters", exact: true }).click();
    await page.getByLabel("Minimum", { exact: true }).fill("100");
    await page.getByRole("button", { name: "Apply" }).click();

    await expect(bigRow).toHaveCount(1);
    await expect(smallRow).toHaveCount(0);
    await expect(page.getByText("Amount 100.00+")).toBeVisible();
  });
});

// The controls card and the table's total row: the two things a user reads to
// know what they are looking at. The total must net the rows on screen, and
// the card must hand the search box over to categorising on a selection.
test.describe("ledger controls card and total row", () => {
  test.beforeEach(({ browserName }) => {
    test.skip(browserName !== "chromium", "journey runs on chromium only");
  });

  test("the total nets the filtered rows, and selecting swaps search for categorize", async ({
    page,
  }) => {
    const token = `${Date.now()}`;
    const account = `Total-${token}`;
    const small = `Small-${token}`;
    const big = `Big-${token}`;

    await signIn(page);
    await ensureTransactionsEnabled(page);

    await page.goto("/transactions");
    const csv = `date,description,amount\n10/01/2026,${small},-12.00\n10/06/2026,${big},-900.00\n`;
    await importCsv(page, csv);
    const accountSelect = page
      .locator("select")
      .filter({ has: page.locator("option", { hasText: "New account" }) });
    await accountSelect.selectOption("__new__");
    await page.getByPlaceholder("e.g. Current account").fill(account);
    await page.getByRole("button", { name: /Import 2 transaction/ }).click();
    await expect(page.getByText(/Imported 2/)).toBeVisible();

    await page.goto("/transactions");

    // Filtering to the January row alone must move the total with it, not
    // leave it reporting the unfiltered ledger.
    await page.getByRole("button", { name: "Filters", exact: true }).click();
    await fillDate(page, "From", "2026-01-01");
    await fillDate(page, "To", "2026-03-31");
    await page.getByRole("button", { name: "Apply" }).click();

    // In the default money format, as Settings sets it.
    await expect(page.locator("tfoot")).toContainText("−£12");
    await expect(page.locator("tfoot")).toContainText("Total · 1 transaction");

    // Selecting a row hands the search box's slot to the categorize control.
    await expect(
      page.getByPlaceholder("Search description, note, category or transfer…"),
    ).toBeVisible();
    await page.getByRole("checkbox", { name: `Select ${small}` }).check();

    await expect(page.getByText("1 selected")).toBeVisible();
    await expect(
      page.getByPlaceholder("Search description, note, category or transfer…"),
    ).toBeHidden();
    await expect(
      page.getByRole("button", {
        name: "Set category for selected transactions",
      }),
    ).toBeVisible();

    // Clearing gives the search box back.
    await page.getByRole("button", { name: "Clear", exact: true }).click();
    await expect(
      page.getByPlaceholder("Search description, note, category or transfer…"),
    ).toBeVisible();
  });
});

// The Show strip's pills are the drawer's own ?uncat=1, ?check=1 and ?pairs=1.
// Rows are seeded straight into the database: the journey under test is each
// pill and its chip, not the import. A URL change, not a server action, so it
// runs on every engine.
test.describe("Show strip of quick filters", () => {
  test("each pill narrows the ledger, lit with no chip or badge, and a second click undoes it", async ({
    page,
    db,
  }) => {
    await signIn(page);
    const user = await signedInUser(db);
    // Loading the ledger provisions the default categories.
    await page.goto("/transactions");
    const category = await db.category.findFirstOrThrow({
      where: { userId: user.id, type: "EXPENSE", deletedAt: null },
    });
    const account = (name: string) =>
      db.account.create({
        data: {
          userId: user.id,
          name,
          ...buildAccountData({ type: "CURRENT_ACCOUNT" }),
        },
      });
    const current = await account("Strip Current");
    const savings = await account("Strip Savings");
    const row = (description: string, extra: object = {}) => ({
      userId: user.id,
      accountId: current.id,
      date: new Date("2026-03-05"),
      amount: -4.2,
      description,
      ...extra,
    });
    await db.transaction.createMany({
      data: [
        row("Needs a category"),
        row("Pencilled in", {
          categoryId: category.id,
          isCategoryConfirmed: false,
        }),
        row("Already filed", { categoryId: category.id }),
        row("Moved to savings", {
          amount: -300,
          categoryId: category.id,
        }),
        {
          ...row("Arrived from current", {
            amount: 300,
            categoryId: category.id,
          }),
          accountId: savings.id,
        },
      ],
    });
    await page.goto("/transactions");

    const strip = page.getByRole("group", { name: "Show" });
    const filed = page.locator("tr", { hasText: "Already filed" });
    // Named by label alone: the count in the name changes with the view.
    const pills = {
      uncategorised: strip.getByRole("button", { name: /^Uncategorised, / }),
      toApprove: strip.getByRole("button", { name: /^To approve, / }),
      transfers: strip.getByRole("button", { name: /^Possible transfers, / }),
    };
    // Each pill counts what pressing it now would show, every other filter
    // kept. A pill at 0 stays, showing 0.
    const expectCounts = async (counts: {
      uncategorised: number;
      toApprove: number;
      transfers: number;
    }) => {
      await expect(pills.uncategorised).toHaveAccessibleName(
        `Uncategorised, ${counts.uncategorised}`,
      );
      await expect(pills.toApprove).toHaveAccessibleName(
        `To approve, ${counts.toApprove}`,
      );
      await expect(pills.transfers).toHaveAccessibleName(
        `Possible transfers, ${counts.transfers}`,
      );
    };
    const unfiltered = { uncategorised: 1, toApprove: 2, transfers: 1 };
    const cases = [
      {
        pill: pills.uncategorised,
        shown: ["Needs a category"],
        counts: { uncategorised: 1, toApprove: 1, transfers: 0 },
      },
      {
        pill: pills.toApprove,
        shown: ["Needs a category", "Pencilled in"],
        counts: { uncategorised: 1, toApprove: 2, transfers: 0 },
      },
      {
        pill: pills.transfers,
        shown: ["Moved to savings", "Arrived from current"],
        counts: { uncategorised: 0, toApprove: 0, transfers: 1 },
      },
    ];
    for (const { pill, shown, counts } of cases) {
      await expect(pill).toHaveAttribute("aria-pressed", "false");
      await expect(filed).toHaveCount(1);
      await expectCounts(unfiltered);

      await pill.click();
      await expect(pill).toHaveAttribute("aria-pressed", "true");
      // The lit pill alone says it is on: no chip, and not in the badge.
      await expect(page.getByLabel("Active filters")).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Filters" })).toBeVisible();
      await expect(filed).toHaveCount(0);
      for (const description of shown) {
        await expect(page.locator("tr", { hasText: description })).toHaveCount(
          1,
        );
      }
      // The counts follow the view: a lit pill's is the rows shown.
      await expectCounts(counts);

      await pill.click();
      await expect(pill).toHaveAttribute("aria-pressed", "false");
      await expect(filed).toHaveCount(1);
    }

    // Set from the drawer's side (the same param), the pill is lit just the
    // same; a drawer filter beside it keeps its chip and its badge count, and
    // with a search too, every pill counts within all of them.
    await page.goto(`/transactions?check=1&acct=${current.id}&q=pencil`);
    await expect(pills.toApprove).toHaveAttribute("aria-pressed", "true");
    await expect(
      page.getByRole("button", { name: "Filters (1 active)" }),
    ).toBeVisible();
    await expect(
      page.getByLabel("Active filters").getByRole("listitem"),
    ).toHaveCount(1);
    await expect(
      page.getByRole("button", { name: "Remove filter: Strip Current" }),
    ).toBeVisible();
    await expect(page.locator("tr", { hasText: "Pencilled in" })).toHaveCount(
      1,
    );
    await expectCounts({ uncategorised: 0, toApprove: 1, transfers: 0 });

    // The drawer's Clear all still clears it.
    await page.getByRole("button", { name: "Filters (1 active)" }).click();
    await page.getByRole("button", { name: "Clear all" }).click();
    await expect(pills.toApprove).toHaveAttribute("aria-pressed", "false");
    await expect(page.locator("tr", { hasText: "Pencilled in" })).toHaveCount(
      1,
    );
  });

  // Layout, so every engine runs it. Neither a selection nor a count growing
  // into the thousands may change the strip's height and so move the table.
  test("the strip keeps its height: on selecting, and as counts grow", async ({
    page,
    db,
  }) => {
    await signIn(page);
    const user = await signedInUser(db);
    const account = await db.account.create({
      data: {
        userId: user.id,
        name: "Strip Layout",
        ...buildAccountData({ type: "CURRENT_ACCOUNT" }),
      },
    });
    const rows = (count: number, from: number) =>
      Array.from({ length: count }, (_, i) => ({
        userId: user.id,
        accountId: account.id,
        date: new Date("2026-03-05"),
        amount: -(from + i),
        description: `Unfiled ${from + i}`,
      }));
    await db.transaction.createMany({ data: rows(3, 1) });
    await page.goto("/transactions");

    const strip = page.getByLabel("Show");
    const header = page.getByRole("columnheader", { name: /Description/ });
    // The strip's own part only: its height, and the table's distance below
    // it. (The controls row above swaps its contents on a selection, which is
    // that row's business.)
    const layout = async () => {
      const box = await strip.boundingBox();
      const table = await header.boundingBox();
      if (!box || !table) throw new Error("strip or table not laid out");
      return { height: box.height, below: table.y - (box.y + box.height) };
    };
    await expect(
      strip.getByRole("button", { name: "Uncategorised, 3" }),
    ).toBeVisible();
    await expect(header).toBeVisible();
    const before = await layout();
    expect(before.height).toBeGreaterThan(0);
    // To a twentieth of a pixel: engines round sub-pixel positions slightly
    // differently between layouts, and a real shift is whole pixels.
    const unmoved = {
      height: expect.closeTo(before.height, 1),
      below: expect.closeTo(before.below, 1),
    };

    await page.getByRole("checkbox", { name: "Select Unfiled 1" }).check();
    await expect(strip).toHaveAttribute("inert", "");
    await expect(strip).toBeHidden();
    expect(await layout()).toEqual(unmoved);

    await page.getByRole("button", { name: "Clear" }).click();
    await expect(strip).toBeVisible();

    await db.transaction.createMany({ data: rows(1231, 4) });
    await page.reload();
    await expect(
      strip.getByRole("button", { name: "Uncategorised, 1,234" }),
    ).toBeVisible();
    expect(await layout()).toEqual(unmoved);

    // A lit pill is the only sign its filter is on, so with one lit the strip
    // stays through a selection, still in place.
    await page.goto("/transactions?uncat=1");
    await page
      .getByRole("checkbox", { name: /^Select Unfiled / })
      .first()
      .check();
    await expect(strip).toBeVisible();
    await expect(
      strip.getByRole("button", { name: "Uncategorised, 1,234" }),
    ).toHaveAttribute("aria-pressed", "true");
    expect(await layout()).toEqual(unmoved);
  });
});
