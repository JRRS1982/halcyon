import { expect, test } from "@playwright/test";

test.describe("legal pages", () => {
  test("privacy page renders signed-out", async ({ page }) => {
    await page.goto("/privacy");
    await expect(
      page.getByRole("heading", { name: "Privacy Policy" }),
    ).toBeVisible();
    await expect(page).toHaveURL(/\/privacy$/); // not redirected to sign-in
  });

  // AI category suggestions send merchant names to Anthropic (ADR-005). The
  // policy has to say so before the feature can be switched on: Anthropic as a
  // processor, consent as the basis, the US transfer and Anthropic's
  // retention, and no leftover promise that nothing leaves the account.
  test("privacy page names Anthropic and how AI suggestions use data", async ({
    page,
  }) => {
    await page.goto("/privacy");

    const processors = page.getByRole("table");
    await expect(
      processors.getByRole("row", { name: /^Anthropic/ }),
    ).toContainText("Merchant names");
    await expect(page.getByText(/Six service providers/)).toBeVisible();
    await expect(
      page
        .getByRole("listitem")
        .filter({ hasText: /^AI category suggestions —/ }),
    ).toContainText("Basis: your consent");
    await expect(page.getByText(/within 30 days/)).toBeVisible();
    await expect(
      page.getByText(/processes them in the United States/),
    ).toBeVisible();
    await expect(
      page.getByText("nothing outside your own account"),
    ).toHaveCount(0);
  });

  test("terms page renders signed-out", async ({ page }) => {
    await page.goto("/terms");
    await expect(
      page.getByRole("heading", { name: "Terms of Service" }),
    ).toBeVisible();
    await expect(page).toHaveURL(/\/terms$/);
  });

  test("cookie policy renders signed-out", async ({ page }) => {
    await page.goto("/cookies");
    await expect(
      page.getByRole("heading", { name: "Cookie Policy" }),
    ).toBeVisible();
    await expect(page).toHaveURL(/\/cookies$/);
  });

  test("footer links navigate to the legal pages", async ({ page }) => {
    await page.goto("/");
    await page
      .getByRole("contentinfo")
      .getByRole("link", { name: "Privacy" })
      .click();
    await expect(page).toHaveURL(/\/privacy$/);
    await page.goBack();
    await page
      .getByRole("contentinfo")
      .getByRole("link", { name: "Cookies" })
      .click();
    await expect(page).toHaveURL(/\/cookies$/);
    await page.goBack();
    await page
      .getByRole("contentinfo")
      .getByRole("link", { name: "Terms" })
      .click();
    await expect(page).toHaveURL(/\/terms$/);
  });

  test("sign-up page presents the terms before account creation", async ({
    page,
  }) => {
    await page.goto("/sign-up");
    const consent = page.getByText(/you agree to the/i);
    await expect(consent).toBeVisible();
    await expect(
      consent.getByRole("link", { name: "Terms of Service" }),
    ).toHaveAttribute("href", "/terms");
    await expect(
      consent.getByRole("link", { name: "Privacy Policy" }),
    ).toHaveAttribute("href", "/privacy");
  });
});
