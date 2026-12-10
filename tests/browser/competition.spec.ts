import { expect, test } from "@playwright/test";

test("shows the same live match in the tournament, ticker and scoreboard", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/tournaments");
  const featured = page.locator(".featured-matches a.match-card").first();
  await expect(featured).toBeVisible();
  const href = await featured.getAttribute("href");
  const opponents = await featured
    .locator(".match-team-name")
    .allTextContents();
  const scores = await featured.locator(".match-team-score").allTextContents();

  await page.locator(`.ticker a[href="${href}"]:visible`).click();
  const scoreboard = page.locator(".scoreboard");
  await expect(scoreboard.getByText("Live", { exact: true })).toBeVisible();
  await expect(scoreboard.locator(".scoreboard-team strong")).toHaveText(
    opponents,
  );
  await expect(scoreboard.locator(".scoreboard-score")).toHaveText(scores);
  await scoreboard.locator('a[href^="/tournaments/"]').click();

  for (const tab of ["Matches", "Bracket"]) {
    await page.getByRole("button", { name: tab, exact: true }).click();
    const match = page.locator(`a.match-card[href="${href}"]`);
    await expect(match.getByText("Live", { exact: true })).toBeVisible();
    await expect(match.locator(".match-team-name")).toHaveText(opponents);
    await expect(match.locator(".match-team-score")).toHaveText(scores);
  }
});

test("labels direct match links as samples and translates the best-of format", async ({
  page,
}) => {
  await page.goto("/matches/m1");
  const scoreboard = page.locator(".scoreboard");
  await expect(
    scoreboard.getByText("Sample match", { exact: true }),
  ).toBeVisible();
  await expect(scoreboard).toContainText("Best of 3");
  await page
    .getByRole("banner")
    .getByRole("button", { name: "Language & region", exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("combobox", { name: "Language", exact: true }).click();
  await page.getByRole("option", { name: "Polski", exact: true }).click();
  await page.keyboard.press("Escape");
  await expect(
    scoreboard.getByText("Przykładowy mecz", { exact: true }),
  ).toBeVisible();
  await expect(scoreboard).toContainText("BO3");
});
