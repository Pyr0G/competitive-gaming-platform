import { test, expect, type Page } from "@playwright/test";
import type { AuthResponse, ConversationSummary } from "../../shared/contracts";
import type { OwnGameAccountsResponse } from "../../shared/game-accounts";

const user = {
  id: "00000000-0000-4000-8000-000000000001",
  username: "SettingsFixture",
  bio: "",
  createdAt: "2026-01-01T00:00:00.000Z",
  email: "fixture@example.com",
  emailVerified: true,
  language: "en",
  locale: "en-GB",
  timeZone: "UTC",
  isAdmin: false,
  gaming: { role: null, languages: [], availability: [] },
  faceit: null,
  faceitLinkAvailable: false,
} satisfies NonNullable<AuthResponse["account"]>;

async function mockSession(page: Page) {
  await page.route("**/api/auth/me", (route) =>
    route.fulfill({ json: { account: user, csrfToken: "fixture-session" } }),
  );
  await page.route("**/api/account/game-accounts", (route) =>
    route.fulfill({
      json: {
        accounts: [],
        modes: { faceit: "sandbox", steam: "sandbox", riot: "sandbox" },
      } satisfies OwnGameAccountsResponse,
    }),
  );
  await page.route("**/api/sync?*", (route) =>
    route.fulfill({
      json: { conversations: [], unreadCount: 0, messages: [], hasMore: false },
    }),
  );
}

test("refreshes the same account while preserving edited fields", async ({
  page,
}) => {
  await mockSession(page);
  await page.goto("/account");
  const bio = page.getByLabel(/^About you/);
  await bio.fill("My unsaved draft");
  await page.route("**/api/auth/me", (route) =>
    route.fulfill({
      json: {
        csrfToken: "fixture-session",
        account: {
          ...user,
          username: "ChangedName",
          gaming: { ...user.gaming, role: "igl" },
        },
      },
    }),
  );
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(page.getByLabel(/^Username/)).toHaveValue("ChangedName");
  await expect(page.getByLabel("Main CS2 role")).toHaveValue("igl");
  await expect(bio).toHaveValue("My unsaved draft");
});

test("discards a queued settings save when the session ends", async ({
  page,
}) => {
  await mockSession(page);
  await page.goto("/account");
  await page.getByLabel("Main CS2 role").selectOption("support");
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  let writes = 0;
  await page.route("**/api/account/gaming", (route) => {
    writes++;
    return route.fulfill({ status: 401, json: {} });
  });
  await page.route("**/api/auth/me", async (route) => {
    await held;
    await route.fulfill({ json: { account: null, csrfToken: null } });
  });
  try {
    const started = page.waitForRequest("**/api/auth/me");
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await started;
    await page.getByRole("button", { name: "Save gaming profile" }).click();
  } finally {
    release();
  }
  await expect(
    page.getByRole("button", { name: "Save gaming profile" }),
  ).toHaveCount(0);
  expect(writes).toBe(0);
});

test("accepts a password of 128 supplementary Unicode characters", async ({
  page,
}) => {
  await page.goto(`/activate#token=${"0".repeat(64)}`);
  const password = page.getByLabel(/^Password/);
  const value = "🎮".repeat(128);
  await password.fill(value);
  await expect(password).toHaveValue(value);
  expect(
    await password.evaluate((input: HTMLInputElement) => input.validity.valid),
  ).toBe(true);
  await password.fill(value + "a");
  expect(
    await password.evaluate(
      (input: HTMLInputElement) => input.validity.patternMismatch,
    ),
  ).toBe(true);
  await page.goto("/login");
  await page.getByLabel("Password", { exact: true }).fill(value);
  await expect(page.getByLabel("Password", { exact: true })).toHaveValue(value);
});

test("reuses a chat send identifier on retry and renews it for the next message", async ({
  page,
}) => {
  await mockSession(page);
  const conversation: ConversationSummary = {
    id: "00000000-0000-4000-8000-000000000002",
    player: {
      ...user,
      id: "00000000-0000-4000-8000-000000000003",
      username: "FixturePeer",
    },
    unreadCount: 0,
    lastMessage: null,
    blockedByMe: false,
    blockedByOther: false,
    unavailable: false,
  };
  await page.route("**/api/sync?*", (route) =>
    route.fulfill({
      json: {
        conversations: [conversation],
        unreadCount: 0,
        messages: [],
        hasMore: false,
      },
    }),
  );
  const attempts: string[] = [];
  await page.route("**/api/conversations/*/messages", (route) => {
    const body = route.request().postDataJSON() as {
      body: string;
      clientId: string;
    };
    attempts.push(body.clientId);
    if (attempts.length === 1) return route.abort("failed");
    return route.fulfill({
      json: {
        message: {
          ...body,
          id: attempts.length,
          senderId: user.id,
          conversationId: conversation.id,
          createdAt: user.createdAt,
        },
      },
    });
  });
  await page.goto("/account");
  await page
    .getByRole("button", { name: "Open messages", exact: true })
    .click();
  await page.getByRole("button", { name: /FixturePeer/ }).click();
  const input = page.locator(".message-composer textarea");
  const send = page.locator(".message-composer button");
  await input.fill("Practice starts at six");
  await send.click();
  await expect(page.locator(".message-composer [role=alert]")).toBeVisible();
  await send.click();
  await expect(input).toHaveValue("");
  await input.fill("Practice starts at six");
  await send.click();
  await expect(input).toHaveValue("");
  expect(attempts).toHaveLength(3);
  expect(attempts[1]).toBe(attempts[0]);
  expect(attempts[2]).not.toBe(attempts[0]);
});

test("sign-in clears stale account drafts after startup session validation fails", async ({
  page,
}) => {
  await mockSession(page);
  await page.route("**/api/auth/me", (route) =>
    route.fulfill({
      status: 503,
      json: { error: { code: "SERVICE_UNAVAILABLE" } },
    }),
  );
  await page.route("**/api/auth/login", (route) =>
    route.fulfill({ json: { account: user, csrfToken: "fixture-session" } }),
  );
  const stale = "cgp.draft.team.00000000-0000-4000-8000-000000000002";
  const current = "cgp.draft.recruit." + user.id;
  await page.addInitScript(
    ([previous, owner]) => {
      sessionStorage.setItem(previous, "former owner's draft");
      sessionStorage.setItem(owner, "current owner's draft");
    },
    [stale, current],
  );
  const startup = page.waitForResponse("**/api/auth/me");
  await page.goto("/login");
  expect((await startup).status()).toBe(503);
  await expect(page.getByLabel("Username or email")).toBeVisible();
  expect(await page.evaluate((key) => sessionStorage.getItem(key), stale)).toBe(
    "former owner's draft",
  );
  await page.getByLabel("Username or email").fill(user.username);
  await page
    .getByLabel("Password", { exact: true })
    .fill("Synthetic sign-in password!");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/account$/);
  expect(
    await page.evaluate(
      (keys) => keys.map((key) => sessionStorage.getItem(key)),
      [stale, current],
    ),
  ).toEqual([null, "current owner's draft"]);
});
