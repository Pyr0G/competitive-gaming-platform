import { expect, test } from "@playwright/test";
import { registerUsingApi } from "./account-mail";
import { sql } from "./database";

test.beforeAll(() => {
  sql("DELETE FROM rate_limits");
});

test("only shows a player's team and game after a successful membership lookup", async ({
  page,
  baseURL,
}) => {
  const origin = new URL(baseURL!).origin;
  const signup = await registerUsingApi(
    page.request,
    origin,
    "ProfileCaptain",
    "Synthetic player profile passphrase!",
  );
  expect(signup.status()).toBe(201);
  const { account, csrfToken } = await signup.json();
  const profile = `/players/${account.id}`;
  const membership = `**/api${profile}/teams`;
  const card = page.locator(".player-card-identity");
  const details = card.locator(".player-card-team, .game-chip");
  await page.goto(profile);
  await expect(card.getByText("No visible team")).toBeVisible();
  await expect(card.getByText("No game listed")).toBeVisible();

  const response = await page.request.post("/api/teams", {
    headers: { Origin: origin, "X-CSRF-Token": csrfToken },
    data: { name: "Card Lineup", tag: "CARD", game: "cs2" },
  });
  expect(response.status()).toBe(201);
  const { team } = await response.json();
  await page.reload();
  await expect(card.getByRole("link", { name: /Card Lineup/ })).toHaveAttribute(
    "href",
    `/teams/${team.id}`,
  );
  await expect(card.getByText("CS2", { exact: true })).toBeVisible();

  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(membership, async (route) => {
    await held;
    await route.fulfill({
      status: 429,
      json: { error: { code: "RATE_LIMITED" } },
    });
  });
  const limited = page.waitForResponse(membership);
  try {
    await page.reload();
    await expect(
      card.getByRole("heading", { name: account.username }),
    ).toBeVisible();
    await expect(details).toHaveCount(0);
  } finally {
    release();
  }
  expect((await limited).status()).toBe(429);
  await expect(details).toHaveCount(0);

  await page.unroute(membership);
  await page.context().clearCookies();
  await page.reload();
  await expect(
    card.getByRole("heading", { name: account.username }),
  ).toBeVisible();
  await expect(card.getByText("No visible team")).toBeVisible();
  await expect(card.getByRole("link", { name: /Card Lineup/ })).toHaveCount(0);
});

test("reports empty team searches and game filters with demo mode disabled", async ({
  page,
  baseURL,
}) => {
  const signup = await registerUsingApi(
    page.request,
    new URL(baseURL!).origin,
    "DirectoryViewer",
    "Synthetic directory passphrase!",
  );
  expect(signup.status()).toBe(201);
  await page.addInitScript(() =>
    localStorage.setItem("cgp.demo.enabled", "false"),
  );
  await page.goto("/teams");
  const directory = page.getByRole("main");
  const search = directory.getByLabel("Search teams by name or tag");
  const none = directory.getByText("No teams match your search.");
  await search.fill("unmatched directory query");
  await expect(none).toBeVisible();
  await search.fill("x");
  await expect(
    directory.getByText("Enter at least 2 characters."),
  ).toBeVisible();
  await expect(none).toHaveCount(0);
  await search.clear();
  await page.route("**/api/teams?game=valorant", (route) =>
    route.fulfill({ json: { teams: [], nextCursor: null } }),
  );
  await page.setViewportSize({ width: 360, height: 800 });
  await directory
    .getByRole("button", { name: "Valorant", exact: true })
    .click();
  await expect(none).toBeVisible();
});
