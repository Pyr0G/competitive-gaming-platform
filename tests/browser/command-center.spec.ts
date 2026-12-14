import { expect, test } from "@playwright/test";
import { registerUsingApi } from "./account-mail";
import { sql } from "./database";

test.beforeEach(async ({ page, baseURL }) => {
  sql("DELETE FROM rate_limits");
  const response = await registerUsingApi(
    page.request,
    baseURL!,
    `CommandAdmin${crypto.randomUUID().slice(0, 8)}`,
    "Synthetic administrator password 42!",
  );
  expect(response.status()).toBe(201);
  const { account } = await response.json();
  sql(`UPDATE users SET is_admin = 1 WHERE id = '${account.id}'`);
  await page.goto("/admin");
});

test("opens separate pending and active team queues", async ({ page }) => {
  const overview = page.getByRole("region", { name: "Platform overview" });
  await overview.getByRole("button", { name: /Teams awaiting review/ }).click();
  await expect(
    page.getByRole("heading", { name: "Pending teams" }),
  ).toBeVisible();
  const response = page.waitForResponse("**/api/admin/teams?status=active");
  await overview.getByRole("button", { name: /Active teams/ }).click();
  expect((await response).status()).toBe(200);
  await expect(
    page.getByRole("button", { name: "Active", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "All", exact: true }).click();
  await expect(page).toHaveURL("/admin/moderation");
});

test("loads a draft banner only after requesting a preview of that URL", async ({
  page,
}) => {
  const requests: string[] = [];
  await page.route("https://example.com/**", async (route) => {
    requests.push(route.request().url());
    await route.fulfill({
      contentType: "image/png",
      path: "public/brand/favicon.png",
    });
  });
  await page.getByRole("button", { name: "Updates", exact: true }).click();
  await page.getByRole("button", { name: "New update" }).click();
  const editor = page.getByRole("dialog", { name: "New update" });
  const banner = editor.getByRole("textbox", { name: "Banner image URL" });
  const preview = editor.getByRole("button", { name: "Load banner preview" });
  const image = editor.locator("img.news-banner");
  const address = "https://example.com/banner.png";
  await banner.fill("https://example.com/");
  await banner.pressSequentially("banner.png");
  await expect(preview).toBeEnabled();
  await expect(image).toHaveCount(0);
  expect(requests).toEqual([]);
  await preview.click();
  await expect(image).toHaveAttribute("src", address);
  await expect.poll(() => requests).toEqual([address]);
  await banner.fill(address + "?draft=2");
  await expect(preview).toBeEnabled();
  await expect(image).toHaveCount(0);
  await editor.getByRole("button", { name: "Cancel" }).click();
  await expect(editor).toHaveCount(0);
  expect(requests).toEqual([address]);
});
