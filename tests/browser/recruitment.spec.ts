import { expect, test } from "@playwright/test";
import type { AuthResponse } from "../../shared/contracts";
import { sql } from "./database";
import { registerUsingApi } from "./account-mail";

test("filters, ranks and saves listings in the admin recruitment preview", async ({
  page,
  baseURL,
}) => {
  const username = "RecruitmentPreview";
  const password = "Synthetic preview password 42!";
  const response = await registerUsingApi(
    page.request,
    new URL(baseURL!).origin,
    username,
    password,
  );
  expect(response.status()).toBe(201);
  const { account } = (await response.json()) as AuthResponse;
  await page.goto("/recruitment");
  await expect(
    page.getByRole("heading", { name: "No listings yet" }),
  ).toBeVisible();
  sql(`UPDATE users SET is_admin = 1 WHERE id = '${account!.id}'`);
  await page.reload();

  const filters = page.getByRole("group", { name: "Listing filters" });
  const role = filters.getByLabel("Role");
  const level = filters.getByLabel("Level");
  const time = filters.getByLabel("Availability");
  const titles = page.getByRole("article").getByRole("heading");
  const support = "NVG looking for support";
  const awp = "AWPer free agent";
  const entry = "Northline needs entry";
  await expect(titles).toHaveText([support, awp, entry]);
  const verified = filters.getByLabel("Verified accounts only");
  await verified.check();
  await expect(titles).toHaveText([support, awp]);
  await verified.uncheck();
  await role.selectOption("awp");
  await expect(titles).toHaveText([awp]);
  await level.selectOption("8-10");
  await time.selectOption("weekends");
  await expect(titles).toHaveText([awp]);
  await time.selectOption("evenings");
  await expect(
    page.getByRole("heading", { name: "No listings match these filters" }),
  ).toBeVisible();
  await expect(titles).toHaveCount(0);
  await role.selectOption("");
  await expect(titles).toHaveText([support]);
  await time.selectOption("");
  await expect(titles).toHaveText([support, awp, entry]);
  await level.selectOption("5-7");
  await expect(titles).toHaveText([support, entry]);
  await level.selectOption("1-4");
  await expect(titles).toHaveCount(0);
  await level.selectOption("");
  await expect(titles).toHaveText([support, awp, entry]);

  await page
    .getByRole("combobox", { name: "Rank", exact: true })
    .selectOption("diamond");
  await page.getByRole("button", { name: "Best match" }).click();
  await expect(titles).toHaveText([awp, support, entry]);
  const awpCard = page.getByRole("article").filter({ hasText: awp });
  await expect(awpCard.getByTitle("Match score")).toHaveText("71%");
  await page.getByRole("button", { name: "Newest" }).click();
  await expect(titles).toHaveText([support, awp, entry]);
  await expect(page.getByTitle("Match score")).toHaveCount(0);

  await awpCard.getByRole("button", { name: "Save listing" }).click();
  await page.reload();
  await page.getByRole("button", { name: "Saved (1)" }).click();
  await expect(titles).toHaveText([awp]);
  await awpCard.getByRole("button", { name: "Remove from saved" }).click();
  await expect(titles).toHaveCount(0);
  await page.getByRole("button", { name: "Saved (0)" }).click();
  await expect(titles).toHaveText([support, awp, entry]);
});
