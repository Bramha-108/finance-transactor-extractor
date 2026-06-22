import { test, expect } from "@playwright/test";

/**
 * End-to-end smoke test for the full flow described in the spec:
 * register -> login -> parse a transaction -> see it in the table ->
 * a second, separate user never sees the first user's data.
 *
 * Requires both the backend (port 4000) and frontend (port 3000) running
 * against a real (test) Postgres database. See README "Running E2E tests".
 */

function uniqueEmail(prefix: string) {
  return `${prefix}-${Date.now()}-${Math.floor(Math.random() * 10000)}@example.com`;
}

test("register, login, and parse a transaction end-to-end", async ({ page }) => {
  page.on('console', msg => console.log('BROWSER LOG:', msg.text()));
  page.on('pageerror', err => console.log('BROWSER ERROR:', err.message));

  const email = uniqueEmail("user-a");

  await page.goto("/register");
  await page.getByLabel("Name").fill("User A");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill("correct-horse-battery");
  await page.getByRole("button", { name: "Create account" }).click();

  await expect(page).toHaveURL("/", { timeout: 25000 });

  await page.getByPlaceholder(/Date: 11 Dec 2025/).fill(
    "Date: 11 Dec 2025\nDescription: STARBUCKS COFFEE MUMBAI\nAmount: -420.00\nBalance after transaction: 18,420.50",
  );
  await page.getByRole("button", { name: "Parse & Save" }).click();

  await expect(page.getByText(/Saved/i)).toBeVisible();
  await expect(page.getByText("STARBUCKS COFFEE MUMBAI")).toBeVisible();
});

test("two different users never see each other's transactions", async ({ browser }) => {
  const ctxA = await browser.newContext();
  const ctxB = await browser.newContext();
  const pageA = await ctxA.newPage();
  const pageB = await ctxB.newPage();

  pageA.on('console', msg => console.log('BROWSER LOG (A):', msg.text()));
  pageA.on('pageerror', err => console.log('BROWSER ERROR (A):', err.message));
  pageB.on('console', msg => console.log('BROWSER LOG (B):', msg.text()));
  pageB.on('pageerror', err => console.log('BROWSER ERROR (B):', err.message));

  const emailA = uniqueEmail("isolation-a");
  const emailB = uniqueEmail("isolation-b");

  // User A registers and parses a uniquely identifiable transaction.
  await pageA.goto("/register");
  await pageA.getByLabel("Name").fill("Isolation A");
  await pageA.getByLabel("Email").fill(emailA);
  await pageA.getByLabel("Password").fill("correct-horse-battery");
  await pageA.getByRole("button", { name: "Create account" }).click();
  await expect(pageA).toHaveURL("/", { timeout: 25000 });

  await pageA.getByPlaceholder(/Date: 11 Dec 2025/).fill(
    "Date: 01 Jan 2025\nDescription: SECRET_MERCHANT_A\nAmount: -1.00\nBalance after transaction: 1.00",
  );
  await pageA.getByRole("button", { name: "Parse & Save" }).click();
  await expect(pageA.getByText("SECRET_MERCHANT_A")).toBeVisible();

  // User B registers separately and must not see User A's transaction.
  await pageB.goto("/register");
  await pageB.getByLabel("Name").fill("Isolation B");
  await pageB.getByLabel("Email").fill(emailB);
  await pageB.getByLabel("Password").fill("correct-horse-battery");
  await pageB.getByRole("button", { name: "Create account" }).click();
  await expect(pageB).toHaveURL("/", { timeout: 25000 });

  await expect(pageB.getByText("SECRET_MERCHANT_A")).toHaveCount(0);

  await ctxA.close();
  await ctxB.close();
});
