// tests/e2e/ledger-notes.spec.ts
//
// Writing a note on a ledger row: Details opens the read-only card, Add note
// reveals the editor, and Save stores the note and goes back to the card. The
// unit tests mock the server action, so only this journey shows the note
// reaching the database and coming back after a reload. A server-action
// journey, so it runs on chromium only (see CLAUDE.md, Browser coverage).
import { buildAccountData } from "@/lib/accounts/creation";
import {
  expect,
  signedInUser,
  signIn,
  test,
  withServerAction,
} from "./_helpers/fixtures";

test.describe("Ledger notes", () => {
  test.beforeEach(({ browserName }) => {
    test.skip(browserName !== "chromium", "journey runs on chromium only");
  });

  test("a note added from Details is saved and shows after a reload", async ({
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
    const tx = await db.transaction.create({
      data: {
        userId: user.id,
        accountId: account.id,
        date: new Date("2026-06-27"),
        amount: -5.4,
        description: "Coffee and pastry",
      },
    });
    await page.goto("/transactions");

    const details = page
      .locator("tbody")
      .getByRole("button", { name: /^Details/ });
    await details.click();
    await page
      .getByRole("button", { name: "Add note for Coffee and pastry" })
      .click();
    await page
      .getByRole("textbox", { name: "Note for Coffee and pastry" })
      .fill("Met Sam before work");
    await withServerAction(page, () =>
      page.getByRole("button", { name: "Save", exact: true }).click(),
    );

    // Back to the read-only card, which now offers to edit the note.
    await expect(page.getByText("Met Sam before work")).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Edit note for Coffee and pastry" }),
    ).toBeVisible();
    await expect(
      page.getByRole("textbox", { name: "Note for Coffee and pastry" }),
    ).toHaveCount(0);

    const stored = await db.transaction.findUniqueOrThrow({
      where: { id: tx.id },
      select: { note: true },
    });
    expect(stored.note).toBe("Met Sam before work");

    await page.reload();
    await expect(details).toHaveAccessibleName("Details, with a note");
    await details.click();
    await expect(page.getByText("Met Sam before work")).toBeVisible();
  });
});
