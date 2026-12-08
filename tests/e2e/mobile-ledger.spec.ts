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

    // The Show strip stays one line: it scrolls sideways inside itself
    // rather than wrapping or pushing the page wider.
    const strip = page.getByRole("group", { name: "Show" });
    const stripBox = await strip.boundingBox();
    expect(stripBox).not.toBeNull();
    expect((stripBox?.x ?? 0) + (stripBox?.width ?? 0)).toBeLessThanOrEqual(
      PHONE.width,
    );
    const pillTops = await strip
      .getByRole("button")
      .evaluateAll((pills) => pills.map((p) => p.getBoundingClientRect().top));
    expect(new Set(pillTops).size).toBe(1);
    await expect(
      strip.getByRole("button", { name: "Uncategorised, 2" }),
    ).toBeAttached();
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

// A row near the foot of a phone used to open its category picker upward,
// inside the ledger's clipping scroller, so the search box and the first
// options were cut off under the controls card. On a phone the picker is now
// a panel from the foot of the screen, outside every scroller.
for (const viewport of [PHONE, { width: 390, height: 667 }]) {
  test.describe(`Category picker on a ${viewport.width}×${viewport.height} phone`, () => {
    test.use({ viewport });

    test("the picker's search box and options are on screen", async ({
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

      const popover = page.getByRole("dialog", {
        name: "Category for Supermarket weekly shop",
      });
      await expect(popover).toBeVisible();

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

// The picker is fixed to the window, so it has to follow its trigger as the
// page scrolls and the ledger pans: on the side it opened on, without flipping
// mid-gesture, and gone once the trigger itself has scrolled out of sight. A
// tablet is the size where the ledger still pans sideways.
test.describe("Category picker while the page scrolls", () => {
  const TABLET = { width: 820, height: 700 };
  test.use({ viewport: TABLET });

  test("follows its trigger, keeps its side, and closes when the trigger leaves", async ({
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
      data: Array.from({ length: 12 }, (_, i) => ({
        userId: user.id,
        accountId: account.id,
        date: new Date(`2026-03-${String(i + 1).padStart(2, "0")}`),
        amount: -(10 + i),
        description: `Shop number ${i + 1}`,
      })),
    });

    await page.goto("/transactions");
    const trigger = page
      .getByRole("row")
      .filter({ hasText: "Shop number 12" })
      .getByRole("button", { name: /Uncategori[sz]ed/ });
    // At the foot of the window, so it opens upward.
    await trigger.evaluate((el) => el.scrollIntoView({ block: "end" }));
    await trigger.click();
    const popover = page.getByTestId("combobox-popover");
    await expect(popover).toHaveAttribute("data-side", "above");

    // How far the popover has drifted from where it belongs against the
    // trigger: its bottom edge above the trigger's top, its aligned side flush.
    const drift = () =>
      page.evaluate(() => {
        const pop = document.querySelector<HTMLElement>(
          "[data-testid=combobox-popover]",
        );
        const wrap = pop?.parentElement;
        if (!pop || !wrap) return null;
        const p = pop.getBoundingClientRect();
        const t = wrap.getBoundingClientRect();
        const edge =
          pop.dataset.align === "right" ? p.right - t.right : p.left - t.left;
        return {
          vertical: Math.round(Math.abs(t.top - p.bottom)),
          horizontal: Math.round(Math.abs(edge)),
        };
      });

    // Scroll the trigger up to a third of the way down. Re-measured from
    // scratch there would be more room below, so it would flip; it keeps the
    // side it opened on instead.
    await page.evaluate((h) => {
      const t = document
        .querySelector("[data-testid=combobox-popover]")
        ?.parentElement?.getBoundingClientRect();
      if (t) window.scrollBy(0, t.top - h / 3);
    }, TABLET.height);
    await expect.poll(drift).toEqual({ vertical: 2, horizontal: 0 });
    await expect(popover).toHaveAttribute("data-side", "above");

    // Pan the ledger sideways: the popover moves with the cell.
    await page
      .locator("[data-ledger-scroller]")
      .evaluate((el) => el.scrollBy(60, 0));
    await expect.poll(drift).toEqual({ vertical: 2, horizontal: 0 });

    // Scroll the trigger off the top of the window: nothing is left to anchor
    // to, so the picker closes rather than floating over the page.
    await page.evaluate((h) => window.scrollBy(0, h), TABLET.height);
    await expect(popover).toBeHidden();
  });
});

// A lit Show pill is the only sign its filter is on, so on the narrowest
// phone it must be on screen, not scrolled out of sight inside the strip —
// the last pill included.
test.describe("Show strip on a narrow phone", () => {
  test.use({ viewport: { width: 360, height: 780 } });

  for (const [param, name] of [
    ["uncat=1", /^Uncategorised, /],
    ["check=1", /^To approve, /],
    ["pairs=1", /^Possible transfers, /],
    ["pairs=1&hidden=1", /^Possible transfers, /],
  ] as const) {
    test(`?${param} leaves its lit pill in view`, async ({ page }) => {
      await signIn(page);
      await page.goto(`/transactions?${param}`);
      const pill = page
        .getByRole("group", { name: "Show" })
        .getByRole("button", { name });
      await expect(pill).toHaveAttribute("aria-pressed", "true");
      await expect(pill).toBeInViewport({ ratio: 1 });
    });
  }
});
