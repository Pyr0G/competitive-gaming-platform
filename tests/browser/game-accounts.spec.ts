import { expect, test, type Page } from "@playwright/test";
import type { AuthResponse } from "../../shared/contracts";
import type { OwnGameAccountsResponse } from "../../shared/game-accounts";
import { registerUsingApi } from "./account-mail";

async function signUp(page: Page, origin: string, name: string) {
  const response = await registerUsingApi(
    page.request,
    origin,
    name,
    "Synthetic game profile password 42!",
  );
  expect(response.status()).toBe(201);
  const { account } = (await response.json()) as AuthResponse;
  return account!.id;
}

const settings = "/settings#settings-game-accounts";
const accountsPath = "**/api/account/game-accounts";
const nickname = "SampleEntry";

test("labels sandbox links and requires a new link when live data becomes available", async ({
  page,
  baseURL,
}) => {
  const player = await signUp(page, baseURL!, "SampleGamePlayer");
  await page.goto(settings);
  const card = page.getByRole("article", { name: "FACEIT" });
  await expect(card).toContainText("Sandbox data");
  const input = card.getByLabel("FACEIT nickname");
  await input.fill(nickname);
  await input.press("Enter");
  await card.getByRole("button", { name: "Verify" }).click();
  await expect(card.getByRole("status")).toHaveText("Account verified.");
  const sync = card.getByRole("button", { name: "Sync stats" });
  await sync.click();
  await expect(card.getByRole("status")).toHaveText("Stats updated.");

  await page.goto(`/players/${player}`);
  const badges = page.getByRole("list", { name: "Verified game accounts" });
  await expect(badges).toContainText(nickname);
  await expect(badges).toContainText("Sandbox");
  await expect(page.getByText("No verified game accounts yet.")).toHaveCount(0);
  await page.goto("/recruitment");
  await page.getByRole("button", { name: "Create listing" }).first().click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("from the FACEIT sandbox");

  await page.route(accountsPath, async (route) => {
    const response = await route.fetch();
    const data = (await response.json()) as OwnGameAccountsResponse;
    data.modes.faceit = "live";
    await route.fulfill({ json: data });
  });
  await page.goto("/recruitment");
  const loaded = page.waitForResponse(accountsPath);
  await page.getByRole("button", { name: "Create listing" }).first().click();
  await loaded;
  await expect(dialog.getByLabel("Level")).toHaveValue("6");
  await expect(dialog.locator(".listing-autofill")).toHaveCount(0);
  await page.goto(settings);
  await expect(card).toContainText("Sandbox data");
  await expect(card).toContainText("unlink this sandbox account");
  await expect(sync).toBeDisabled();
  await page.setViewportSize({ width: 360, height: 800 });
  await page.evaluate(() => {
    localStorage.setItem(
      "cgp.preferences",
      JSON.stringify({ language: "pl", region: "PL", timeZone: "UTC" }),
    );
  });
  await page.reload();
  await expect(card).toContainText("odłącz konto testowe");
  expect(
    await card.evaluate((node) => node.scrollWidth <= node.clientWidth),
  ).toBe(true);
  await card.getByRole("button", { name: "Odłącz" }).click();
  await expect(card).toContainText("API na żywo");
  await expect(card.getByLabel("Nick FACEIT")).toBeVisible();
});

test("shows one FACEIT identity and keeps failed updates separate from session loss", async ({
  page,
  baseURL,
}) => {
  const player = await signUp(page, baseURL!, "LiveGamePlayer");
  const account = {
    provider: "faceit",
    game: "cs2",
    displayName: "LiveEntry",
    source: "live",
    verification: "verified",
    skillLevel: 8,
    syncedAt: "2026-01-01T10:00:00Z",
  };
  await page.route(`**/api/players/${player}`, async (route) => {
    const response = await route.fetch();
    const faceit = { nickname: "OAuthEntry", level: 8, status: "current" };
    await route.fulfill({ json: { ...(await response.json()), faceit } });
  });
  const badges = page.getByRole("list", { name: "Verified game accounts" });
  await page.goto(`/players/${player}`);
  await expect(badges).toContainText("OAuthEntry");
  await page.route(`**/api/players/${player}/game-accounts`, (route) =>
    route.fulfill({ json: { accounts: [account] } }),
  );
  await page.reload();
  await expect(badges).toContainText("LiveEntry");
  await expect(badges.getByRole("listitem")).toHaveCount(1);
  await expect(page.locator(".player-card-verified")).not.toContainText(
    "OAuthEntry",
  );
  await page.route(accountsPath, (route) =>
    route.fulfill({
      json: {
        modes: { faceit: "live", steam: "sandbox", riot: "sandbox" },
        accounts: [account],
      },
    }),
  );
  await page.goto(settings);
  const card = page.getByRole("article", { name: "FACEIT" });
  const sync = card.getByRole("button", { name: "Sync stats" });
  const syncPath = accountsPath + "/faceit/sync";
  await page.route(syncPath, (route) =>
    route.fulfill({
      status: 503,
      json: { error: { code: "SERVICE_UNAVAILABLE" } },
    }),
  );
  await sync.click();
  await expect(card.getByRole("alert")).toContainText("unavailable");
  await expect(card.getByRole("status")).toHaveCount(0);
  await page.route(syncPath, (route) =>
    route.fulfill({
      status: 409,
      json: { error: { code: "GAME_ACCOUNT_CHANGED" } },
    }),
  );
  await sync.click();
  await expect(card.getByRole("alert")).toContainText("Reload the page");
  await expect(page).toHaveURL(/\/settings/);
});

test("keeps levels per game and respects edits and restored drafts after delayed autofill", async ({
  page,
  baseURL,
}) => {
  const player = await signUp(page, baseURL!, "ListingLevels");
  let release = () => {};
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(accountsPath, async (route) => {
    await pending;
    await route.fulfill({
      json: {
        modes: { faceit: "live", steam: "sandbox", riot: "sandbox" },
        accounts: [
          {
            provider: "faceit",
            game: "cs2",
            source: "live",
            verification: "verified",
            skillLevel: 8,
          },
        ],
      },
    });
  });
  await page.goto("/recruitment");
  const create = page.getByRole("button", { name: "Create listing" }).first();
  const dialog = page.getByRole("dialog");
  const level = dialog.getByLabel("Level");
  const selectGame = (game: string) =>
    dialog.getByRole("group", { name: "Game" }).getByText(game).click();
  const loaded = page.waitForResponse(accountsPath);
  await create.click();
  await level.fill("3");
  release();
  await loaded;
  await selectGame("Valorant");
  await expect(level).toHaveValue("6");
  await selectGame("CS2");
  await expect(level).toHaveValue("3");
  await expect(dialog.locator(".listing-autofill")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await create.click();
  await expect(level).toHaveValue("8");
  await expect(dialog).toContainText("from your verified FACEIT account");
  await selectGame("Valorant");
  await expect(level).toHaveValue("6");
  await level.fill("4");
  await selectGame("CS2");
  await expect(level).toHaveValue("8");
  await selectGame("Valorant");
  await expect(level).toHaveValue("4");
  await page.evaluate((id) => {
    sessionStorage.setItem(
      "cgp.draft.recruit." + id,
      JSON.stringify({
        type: "player",
        game: "cs2",
        role: "entry",
        level: "2",
        description: "",
      }),
    );
  }, player);
  const restored = page.waitForResponse(accountsPath);
  await page.reload();
  await restored;
  await expect(level).toHaveValue("2");
  await expect(dialog.locator(".listing-autofill")).toHaveCount(0);
});
