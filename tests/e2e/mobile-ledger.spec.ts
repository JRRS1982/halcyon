// tests/e2e/mobile-ledger.spec.ts
//
// On a phone the ledger reads as statement lines rather than a panning table:
// each row's amount and category picker sit on screen with its checkbox, so a
// user can review and categorise without scrolling sideways. Layout-only, so
// it runs on every engine; the rows are seeded straight into the database
// rather than through the import journey.
import { buildAccountData } from "@/lib/accounts/creation";
import { expect, signedInUser, signIn, test } from "./_helpers/fixtures";

const PHONE = { width: 390, height: 844 };

test.describe("Ledger on a phone", () => {
  test.use({ viewport: PHONE });

  test("every row's amount and category are on screen, with no sideways scroll", async ({
    page,
    db,
  }) => {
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
          date: new Date("2026-03-05"),
          amount: -42.5,
          description: "Supermarket weekly shop",
        },
        {
          userId: user.id,
          accountId: account.id,
          date: new Date("2026-03-06"),
          amount: -9.8,
          description: "Coffee and pastry",
        },
      ],
    });

    await page.goto("/transactions");

    const scroller = page.locator("[data-ledger-scroller]");
    await expect(scroller).toBeVisible();

    // Nothing to pan to: the lines fit the phone.
    const { scrollWidth, clientWidth } = await scroller.evaluate((el) => ({
      scrollWidth: el.scrollWidth,
      clientWidth: el.clientWidth,
    }));
    expect(scrollWidth).toBeLessThanOrEqual(clientWidth);

    // The controls row wraps rather than pushing the page sideways: the
    // quick toggle beside Filters is on screen and nothing overflows.
    const controls = page.getByRole("region", { name: "Ledger controls" });
    const toggle = controls.getByRole("button", { name: "Uncategorised, 2" });
    const toggleBox = await toggle.boundingBox();
    expect(toggleBox).not.toBeNull();
    expect((toggleBox?.x ?? 0) + (toggleBox?.width ?? 0)).toBeLessThanOrEqual(
      PHONE.width,
    );
    const viewport = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    }));
    expect(viewport.scrollWidth).toBeLessThanOrEqual(viewport.clientWidth);

    // The row's checkbox, its amount and its category picker are all inside
    // the viewport at once.
    const row = page
      .getByRole("row")
      .filter({ hasText: "Supermarket weekly shop" });
    for (const part of [
      row.getByRole("checkbox", { name: "Select Supermarket weekly shop" }),
      // The amount in the default money format (no decimals).
      row.getByText(/£4[23]$/),
      row.getByRole("button", { name: /Uncategori[sz]ed/ }),
    ]) {
      const box = await part.boundingBox();
      expect(box).not.toBeNull();
      expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(
        PHONE.width,
      );
    }
  });
});

// A row near the foot of a phone opens its category picker upward. The ledger
// sits in a scroller that clips its overflow, and the picker used to be laid
// out inside it, so everything above the scroller's top edge — the search box
// and the first options — was cut off under the controls card.
for (const viewport of [PHONE, { width: 390, height: 667 }]) {
  test.describe(`Category picker on a ${viewport.width}×${viewport.height} phone`, () => {
    test.use({ viewport });

    test("opening upward keeps the search box and options on screen", async ({
      page,
      db,
    }) => {
      await signIn(page);
      const user = await signedInUser(db);
      const account = await db.account.create({
        data: {
          userId: user.id,
          name: "Current Account",
          ...buildAccountData({ type: "CURRENT_ACCOUNT" }),
        },
      });
      await db.transaction.create({
        data: {
          userId: user.id,
          accountId: account.id,
          date: new Date("2026-03-05"),
          amount: -42.5,
          description: "Supermarket weekly shop",
        },
      });

      await page.goto("/transactions");
      await page
        .getByRole("row")
        .filter({ hasText: "Supermarket weekly shop" })
        .getByRole("button", { name: /Uncategori[sz]ed/ })
        .click();

      const popover = page.getByTestId("combobox-popover");
      await expect(popover).toHaveAttribute("data-side", "above");

      // Hit-test rather than measure: a clipped element still has a box, but
      // the point at its centre belongs to whatever is painted there instead.
      const search = popover.getByRole("combobox");
      const firstOption = popover.getByRole("option").first();
      for (const part of [search, firstOption]) {
        const isPainted = await part.evaluate((el) => {
          const r = el.getBoundingClientRect();
          const hit = document.elementFromPoint(
            r.left + r.width / 2,
            r.top + r.height / 2,
          );
          return hit !== null && el.contains(hit);
        });
        expect(isPainted).toBe(true);
      }
      await expect(search).toBeFocused();
    });
  });
}
