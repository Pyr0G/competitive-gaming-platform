import { expect, test, type Page } from "@playwright/test";
import { beginSignup, inboxLink } from "./account-mail";

async function skipToEmailForm(page: Page) {
  const main = page.getByRole("main");
  await expect(main.locator("form")).toBeVisible();
  const skipLink = page.getByRole("link", { name: "Skip to content" });
  await skipLink.press("Enter");
  await expect(main).toBeFocused();
  await expect(page).toHaveURL(/#token=[a-f0-9]{64}$/);
}

test("changes a verified email and recovers the account using the new address", async ({
  page,
  context,
  baseURL,
}) => {
  const origin = new URL(baseURL!).origin;
  const oldEmail = "mailflow@example.com";
  const newEmail = "new-mailflow@example.com";
  const password = "Synthetic registration passphrase 42!";
  const replacement = "Synthetic replacement passphrase 42!";
  await page.goto("/register");
  await beginSignup(page, oldEmail);
  await skipToEmailForm(page);
  await page.getByLabel(/^Email address/).fill(oldEmail);
  await page.getByLabel(/^Username/).fill("MailFlowPlayer");
  await page.getByLabel(/^Password/).fill(password);
  await page.getByLabel("Confirm password", { exact: true }).fill(password);
  await page
    .getByRole("button", { name: "Create account", exact: true })
    .click();
  await expect(page).toHaveURL(/\/account$/);
  const section = page.getByRole("region", { name: "Account email" });
  await section.getByRole("button", { name: "Change email address" }).click();
  await section.getByLabel(/^Email address/).fill(newEmail);
  await section.getByLabel("Current password", { exact: true }).fill(password);
  const requested = page.waitForResponse("**/api/account/email/request");
  await section.getByRole("button", { name: "Send verification link" }).click();
  expect((await requested).ok()).toBe(true);

  const mailTab = await context.newPage();
  await mailTab.goto(inboxLink(newEmail, "confirm-email", origin));
  await skipToEmailForm(mailTab);
  const confirmed = mailTab.waitForResponse("**/api/account/email/confirm");
  await mailTab.getByRole("button", { name: "Confirm email address" }).click();
  expect((await confirmed).status()).toBe(200);
  await mailTab.close();
  await page.reload();
  await expect(section).toContainText(newEmail);
  await page.locator('summary[aria-label="Your account"]').click();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/$/);
  await page.goto("/login");
  await page.getByRole("link", { name: /Forgot.*password/i }).click();
  await page.getByLabel("Email address", { exact: true }).fill(newEmail);
  const recover = page.waitForResponse("**/api/auth/recovery/request");
  await page.getByRole("button", { name: "Send reset link" }).click();
  expect((await recover).status()).toBe(202);
  const reset = inboxLink(newEmail, "recovery", origin);
  await page.goto(reset);
  await skipToEmailForm(page);
  await page.getByLabel(/^New password/).fill(replacement);
  await page.getByLabel("Confirm password", { exact: true }).fill(replacement);
  await page.getByRole("button", { name: "Reset password" }).click();
  await page
    .getByRole("main")
    .getByRole("link", { name: "Sign in", exact: true })
    .click();
  await page.getByLabel("Username or email").fill(newEmail);
  await page.getByLabel("Password", { exact: true }).fill(replacement);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/account$/);
  await expect(section).toContainText(newEmail);
});
