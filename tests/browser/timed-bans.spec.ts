import { expect, test } from "@playwright/test";
import { registerUsingApi } from "./account-mail";
import { sql } from "./database";

const password = "Synthetic timed moderation password!";

test.beforeEach(async ({ page, baseURL }) => {
  sql("DELETE FROM rate_limits; DELETE FROM activation_mail_budget;");
  const response = await registerUsingApi(
    page.request,
    baseURL!,
    `TimedAdmin${crypto.randomUUID().slice(0, 8)}`,
    password,
  );
  expect(response.status()).toBe(201);
  const { account } = await response.json();
  sql(`UPDATE users SET is_admin = 1 WHERE id = '${account.id}'`);
});

test("shows a timed ban in both admin views and preserves its deadline after unbanning", async ({
  page,
  request,
  baseURL,
}) => {
  const name = "TimedPlayer";
  const player = await registerUsingApi(request, baseURL!, name, password);
  expect(player.status()).toBe(201);
  await page.goto("/admin");
  await page.getByLabel("Search users").fill(name);
  const row = page.getByRole("row").filter({ hasText: name });
  const ban = row.getByRole("button", { name: "Ban user", exact: true });
  await ban.click();
  const dialog = page.getByRole("dialog", { name: `Ban ${name}?` });
  const duration = dialog.getByLabel("Duration");
  await expect(duration).toHaveValue("");
  await duration.selectOption({ label: "1 hour" });
  await dialog
    .getByLabel("Moderation reason")
    .fill("Timed account restriction");
  await dialog.getByRole("button", { name: "Ban user" }).click();
  await expect(row.locator("time")).toHaveText(/^Until /);
  const expiresAt = await row.locator("time").getAttribute("datetime");

  await page.getByRole("link", { name: "Open team moderation" }).click();
  await page.getByRole("button", { name: "Bans", exact: true }).click();
  await expect(
    page.getByRole("listitem").filter({ hasText: name }).locator("time"),
  ).toHaveAttribute("datetime", expiresAt!);

  await page
    .getByRole("link", { name: "Manage bans in the users tab" })
    .click();
  await page.getByLabel("Search users").fill(name);
  await row.getByRole("button", { name: "Unban user" }).click();
  const unban = page.getByRole("dialog", { name: `Unban ${name}?` });
  await expect(unban.locator("time")).toHaveAttribute("datetime", expiresAt!);
  await expect(unban.getByLabel("Duration")).toHaveCount(0);
  await unban.getByLabel("Moderation reason").fill("Appeal accepted");
  await unban.getByRole("button", { name: "Unban user" }).click();
  await expect(ban).toBeVisible();
  await page.getByRole("button", { name: "Action log" }).click();
  await expect(
    row.filter({ hasText: "Timed account restriction" }).locator("time"),
  ).toHaveAttribute("datetime", expiresAt!);
});

test("refreshes a stale ban dialog after another tab grants an appeal", async ({
  page,
  request,
  baseURL,
}) => {
  const name = "AppealPlayer";
  const player = await registerUsingApi(request, baseURL!, name, password);
  expect(player.status()).toBe(201);
  await page.goto("/admin");
  await page.getByLabel("Search users").fill(name);
  const row = page.getByRole("row").filter({ hasText: name });
  const ban = { name: "Ban user", exact: true };
  await row.getByRole("button", ban).click();
  const stale = page.getByRole("dialog");
  await stale.getByLabel("Moderation reason").fill("Older decision");
  const other = await page.context().newPage();
  await other.goto("/admin");
  await other.getByLabel("Search users").fill(name);
  const updated = other.getByRole("row").filter({ hasText: name });
  for (const action of ["Ban user", "Unban user"]) {
    const button = { name: action, exact: true };
    await updated.getByRole("button", button).click();
    const dialog = other.getByRole("dialog");
    await dialog.getByLabel("Moderation reason").fill("Newer decision");
    await dialog.getByRole("button", button).click();
    await expect(dialog).toHaveCount(0);
  }
  await other.close();
  await stale.getByRole("button", ban).click();
  await expect(stale.getByRole("alert")).toContainText("The ban changed");
  await expect(stale.getByRole("button", ban)).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(row.getByRole("button", ban)).toBeVisible();
});

test("sets a timed team suspension, restores early and retains the original deadline", async ({
  page,
  request,
  baseURL,
}) => {
  const captain = await registerUsingApi(
    request,
    baseURL!,
    "TimedCaptain",
    password,
  );
  expect(captain.status()).toBe(201);
  const { csrfToken } = await captain.json();
  const name = "Timed Lineup";
  const created = await request.post("/api/teams", {
    headers: { Origin: baseURL!, "X-CSRF-Token": csrfToken },
    data: { name, tag: "TML" },
  });
  expect(created.status()).toBe(201);
  await page.goto("/admin/moderation");
  const row = page.getByRole("row").filter({ hasText: name });
  const suspend = row.getByRole("button", { name: "Suspend team" });
  await suspend.click();
  const dialog = page.getByRole("dialog", { name: "Suspend team" });
  const duration = dialog.getByLabel("Duration");
  await expect(duration).toHaveValue("");
  await duration.selectOption({ label: "7 days" });
  await dialog.getByRole("textbox").fill("Timed team restriction");
  await dialog.getByRole("button", { name: "Confirm" }).click();
  await expect(row.locator("time")).toHaveText(/^Until /);
  const expiresAt = await row.locator("time").getAttribute("datetime");
  await expect(
    row.getByRole("button", { name: "Mark under review" }),
  ).toHaveCount(0);
  await row.getByRole("button", { name: "Restore team" }).click();
  const restore = page.getByRole("dialog", { name: "Restore team" });
  await expect(restore.locator("time")).toHaveAttribute("datetime", expiresAt!);
  await expect(restore.getByLabel("Duration")).toHaveCount(0);
  await restore.getByRole("textbox").fill("Team appeal accepted");
  await restore.getByRole("button", { name: "Confirm" }).click();
  await expect(suspend).toBeVisible();
  await page.getByRole("button", { name: "Action log" }).click();
  await expect(
    page
      .getByRole("listitem")
      .filter({ hasText: "Timed team restriction" })
      .locator("time"),
  ).toHaveAttribute("datetime", expiresAt!);
});
