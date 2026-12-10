import {
  test,
  expect,
  type Browser,
  type BrowserContext,
  type Page,
  type Locator,
} from "@playwright/test";
import { database, sql } from "./database";
import { createHash } from "node:crypto";
import type { AuthResponse } from "../../shared/contracts";

const password = "A synthetic browser password 42!";
const origin = "http://127.0.0.1:5174";

test.beforeEach(() => {
  const registrationKey = createHash("sha256")
    .update("register:ip:local")
    .digest("hex");
  sql(`DELETE FROM rate_limits WHERE key = '${registrationKey}'`);
});

async function expectClearBackdrop(dialog: Locator) {
  expect(
    await dialog.evaluate((element) => ({
      color: getComputedStyle(element, "::backdrop").backgroundColor,
      filter: getComputedStyle(element, "::backdrop").backdropFilter,
    })),
  ).toEqual({ color: "rgba(0, 0, 0, 0)", filter: "none" });
}

async function expectPaddedDialogForm(dialog: Locator) {
  await expect(dialog).toBeVisible();
  const form = dialog.locator(".dialog-inner > .form-stack");
  await expect(form).toBeVisible();
  const layout = await form.evaluate((element) => {
    const style = getComputedStyle(element);
    return {
      padding: [
        style.paddingBlockStart,
        style.paddingBlockEnd,
        style.paddingInlineStart,
        style.paddingInlineEnd,
      ].map(parseFloat),
      fitsWidth: element.scrollWidth <= element.clientWidth,
    };
  });
  expect(Math.min(...layout.padding)).toBeGreaterThanOrEqual(20);
  expect(layout.fitsWidth).toBe(true);
  await expect(form).toHaveCSS("overflow-y", "auto");
}

async function expectNoHorizontalOverflow(page: Page, ...elements: Locator[]) {
  await expect
    .poll(() =>
      page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    )
    .toBe(true);
  for (const element of elements) {
    await expect(element).toBeVisible();
    await expect
      .poll(() =>
        element.evaluate((node) => node.scrollWidth <= node.clientWidth),
      )
      .toBe(true);
  }
}

async function createUser(
  browser: Browser,
  username: string,
  timezoneId = "UTC",
) {
  const context = await browser.newContext({ locale: "en-GB", timezoneId });
  const response = await context.request.post(`${origin}/api/auth/register`, {
    headers: { Origin: origin },
    data: {
      username,
      email: `${username.toLowerCase()}@example.com`,
      password,
      passwordConfirmation: password,
    },
  });
  expect(response.status()).toBe(201);
  const auth = (await response.json()) as AuthResponse;
  return {
    context,
    page: await context.newPage(),
    account: auth.account!,
    csrf: auth.csrfToken!,
  };
}

async function closeChat(page: Page) {
  await page
    .getByRole("dialog", { name: "Messages", exact: true })
    .getByRole("button", { name: "Close", exact: true })
    .click();
}

test("shows home updates and section links, supports keyboard dialogs and has a working mobile navigation", async ({
  page,
  browser,
}, info) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  const home = page.getByRole("main");
  const homeTitle = "One desk for the stack.";
  await expect(
    home.getByRole("heading", { name: homeTitle, exact: true }),
  ).toBeVisible();
  await expect(
    home.getByRole("heading", { name: "Updates", exact: true }),
  ).toBeVisible();
  await expect(
    home.getByRole("heading", { name: "No updates yet", exact: true }),
  ).toBeVisible();
  await expect(
    home.getByRole("link", { name: "Create account", exact: true }),
  ).toHaveAttribute("href", "/register");
  const menuToggle = page.getByRole("button", { name: "Open navigation" });
  const drawer = page.getByRole("dialog", { name: "Main navigation" });
  await expect(
    page.getByRole("navigation", { name: "Main navigation" }),
  ).toBeVisible();
  await page.setViewportSize({ width: 1200, height: 900 });
  await expect(drawer).toHaveCount(0);
  await menuToggle.focus();
  await page.keyboard.press("Shift+Tab");
  await expect(
    page.getByRole("link", { name: "Skip to content" }),
  ).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(menuToggle).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(
    drawer.getByRole("button", { name: "Close", exact: true }),
  ).toBeFocused();
  const sections = [
    { name: "Tournaments", path: "/tournaments" },
    { name: "Teams", path: "/teams" },
    { name: "Recruitment", path: "/recruitment" },
    { name: "Rankings", path: "/rankings" },
  ];
  const drawerNav = drawer.getByRole("navigation");
  await expect(drawerNav.getByRole("link")).toHaveCount(6);
  await expect(
    drawerNav.getByRole("link", { name: "Home", exact: true }),
  ).toBeVisible();
  const wordmark = drawer.getByRole("img", { name: "CGP", exact: true });
  await expect(wordmark).toBeVisible();
  await expect
    .poll(() =>
      wordmark.evaluate((image) => (image as HTMLImageElement).naturalWidth),
    )
    .toBe(360);
  const favicon = await page.request.get("/brand/favicon.png");
  expect(favicon.ok()).toBe(true);
  expect(favicon.headers()["content-type"]).toContain("image/png");
  await expect(page.locator('link[rel="icon"]')).toHaveAttribute(
    "href",
    "/brand/favicon.png",
  );
  await expect(drawer.locator("nav > :last-child")).toHaveText("Guide");
  await expect(drawer).not.toContainText(/Map veto|Counter-Strike 2/);
  for (const { name, path } of sections) {
    await expect(
      drawer.getByRole("link", { name, exact: true }),
    ).toHaveAttribute("href", path);
  }
  await page.keyboard.press("Escape");
  await expect(drawer).toHaveCount(0);
  await expect(menuToggle).toBeFocused();
  for (const { name, path } of sections) {
    await expect(
      home.locator(".home-tiles").getByRole("link", { name: new RegExp(name) }),
    ).toHaveAttribute("href", path);
  }
  for (const { name, path } of sections) {
    await menuToggle.click();
    const link = drawer.getByRole("link", { name, exact: true });
    await link.click();
    await expect(page).toHaveURL(`${origin}${path}`);
    await expect(drawer).toHaveCount(0);
    await menuToggle.click();
    await expect(link).toHaveAttribute("aria-current", "page");
    await page.keyboard.press("Escape");
    await expect(
      home.getByRole("heading", { name, exact: true }),
    ).toBeVisible();
    if (path === "/tournaments") {
      for (const [status, label, href] of [
        ["Live", "View sample rankings", "/rankings"],
        ["Open", "Browse teams", "/teams"],
        ["Upcoming", "Open guide", "/guide"],
      ]) {
        await home.getByRole("button", { name: status, exact: true }).click();
        const card = home.getByRole("article").first();
        await expect(card.getByText(/^Sample event/)).toBeVisible();
        await expect(card.getByRole("link", { name: label })).toHaveAttribute(
          "href",
          href,
        );
      }
    }
  }
  const rankingsTabs = home.locator(".tabs");
  const tournamentRanking = rankingsTabs.getByRole("button", {
    name: "Tournament ranking",
    exact: true,
  });
  await tournamentRanking.click();
  await expect(tournamentRanking).toHaveAttribute("aria-pressed", "true");
  await expect(
    rankingsTabs.getByRole("button", { name: "Global ranking", exact: true }),
  ).toHaveAttribute("aria-pressed", "false");
  await expect(
    home.getByRole("combobox", { name: "Tournament", exact: true }),
  ).toBeVisible();
  await page.screenshot({ path: info.outputPath("rankings-tabs.png") });
  await menuToggle.click();
  await drawerNav.getByRole("link", { name: "Home", exact: true }).click();
  await expect(
    home.getByRole("heading", { name: homeTitle, exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("banner").getByRole("button", { name: "Search CGP" }),
  ).toBeVisible();
  const footer = page.getByRole("contentinfo");
  await expect(footer).toBeVisible();
  await expect(
    footer.getByRole("link", { name: "Guide", exact: true }),
  ).toHaveAttribute("href", "/guide");
  await expect(footer).toContainText(`© ${new Date().getFullYear()} CGP`);
  await footer.getByRole("button", { name: "Search CGP", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Search CGP" })).toBeVisible();
  const searchDialog = page.getByRole("dialog", { name: "Search CGP" });
  await expect(
    searchDialog.getByRole("textbox", { name: "Search CGP", exact: true }),
  ).toBeFocused();
  await expect(
    searchDialog.getByRole("heading", { name: "Search CGP", exact: true }),
  ).toHaveCount(0);
  await expect(
    searchDialog.getByRole("tab", { name: "Teams", exact: true }),
  ).toBeEnabled();
  await expect(
    searchDialog.getByRole("tab", { name: "Tournaments", exact: true }),
  ).toBeDisabled();
  await expect(
    searchDialog.getByText("Tournament search will be available later.", {
      exact: true,
    }),
  ).toBeVisible();
  expect(
    await searchDialog.evaluate((element) => ({
      background: getComputedStyle(element, "::backdrop").backgroundColor,
      filter: getComputedStyle(element, "::backdrop").backdropFilter,
    })),
  ).toEqual({ background: "rgba(0, 0, 0, 0)", filter: "none" });
  await page.keyboard.press("Escape");
  await page.keyboard.press("Control+k");
  await expect(page.getByRole("dialog", { name: "Search CGP" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.goto("/login");
  const authLogo = page.locator(".auth-brand img");
  await expect
    .poll(() =>
      authLogo.evaluate((image) => (image as HTMLImageElement).naturalWidth),
    )
    .toBe(632);
  await page
    .getByLabel("Username or email", { exact: true })
    .fill("DismissPlayer");
  await page
    .getByRole("banner")
    .getByRole("button", { name: "Language & region", exact: true })
    .click();
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(/\/login$/);
  await expect(
    page.getByLabel("Username or email", { exact: true }),
  ).toHaveValue("DismissPlayer");
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(/\/$/);
  await expect(
    home.getByRole("heading", { name: homeTitle, exact: true }),
  ).toBeVisible();
  await page.goto("/register");
  await expect(
    page.getByRole("heading", { name: "Create account", exact: true }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(/\/$/);
  await expect(
    home.getByRole("heading", { name: homeTitle, exact: true }),
  ).toBeVisible();
  await page.screenshot({ path: info.outputPath("home-desktop.png") });
  const mobile = await browser.newContext({
    viewport: { width: 390, height: 844 },
    locale: "en-GB",
  });
  const mobilePage = await mobile.newPage();
  await mobilePage.goto(origin);
  await expect(mobilePage.getByRole("contentinfo")).toBeVisible();
  await expect(
    mobilePage.getByRole("heading", { name: homeTitle, exact: true }),
  ).toBeVisible();
  await mobilePage.getByRole("button", { name: "Open navigation" }).click();
  const mobileNav = mobilePage.getByRole("dialog", { name: "Main navigation" });
  await expect(mobileNav).toBeVisible();
  await expect(
    mobilePage
      .getByRole("dialog")
      .getByRole("img", { name: "CGP", exact: true }),
  ).toBeVisible();
  for (const { name, path } of sections) {
    await expect(
      mobileNav.getByRole("link", { name, exact: true }),
    ).toHaveAttribute("href", path);
  }
  await mobileNav.getByRole("link", { name: "Teams", exact: true }).focus();
  await mobilePage.keyboard.press("Enter");
  await expect(mobilePage).toHaveURL(`${origin}/teams`);
  await expect(mobileNav).toHaveCount(0);
  await expect(
    mobilePage
      .getByRole("main")
      .getByRole("heading", { name: "Teams", exact: true }),
  ).toBeVisible();
  await mobilePage.getByRole("button", { name: "Open navigation" }).click();
  await mobilePage.keyboard.press("Escape");
  const mobileBrand = mobilePage
    .getByRole("banner")
    .getByRole("link", { name: "Home", exact: true });
  await expect(mobileBrand).toBeVisible();
  await expect
    .poll(() =>
      mobileBrand
        .locator("img")
        .evaluate((image) => (image as HTMLImageElement).naturalWidth),
    )
    .toBe(256);
  await mobilePage.goto(`${origin}/guide`);
  await mobileBrand.click();
  await expect(
    mobilePage
      .getByRole("main")
      .getByRole("heading", { name: homeTitle, exact: true }),
  ).toBeVisible();
  await mobilePage.setViewportSize({ width: 320, height: 740 });
  expect(
    await mobilePage.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await mobilePage.screenshot({ path: info.outputPath("home-mobile.png") });
  await mobilePage.getByRole("button", { name: "Open navigation" }).click();
  await mobileNav.getByRole("link", { name: "Rankings", exact: true }).click();
  const mobileRankingsTabs = mobilePage.getByRole("main").locator(".tabs");
  await expect(mobileRankingsTabs).toBeVisible();
  await mobileRankingsTabs
    .getByRole("button", { name: "Tournament ranking" })
    .click();
  await expect(
    mobilePage.getByRole("combobox", { name: "Tournament", exact: true }),
  ).toBeVisible();
  expect(
    await mobilePage.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await mobile.close();
  expect(errors).toEqual([]);
});

test("creates an account through the interface and saves public profile changes", async ({
  page,
}, info) => {
  await page.goto("/register");
  await page.getByLabel(/^Username/).fill("BrowserŁukasz");
  await page.getByLabel(/^Email address/).fill("browser-lukasz@example.com");
  await page.getByLabel(/^Password/).fill("Eight42!");
  await page.getByLabel("Confirm password", { exact: true }).fill("Eight42!");
  await page
    .getByRole("button", { name: "Create account", exact: true })
    .click();
  await expect(page).toHaveURL(/\/account$/);
  await page
    .getByLabel(/^About you/)
    .fill("<script>window.bad = true</script> A player biography.");
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("Changes saved.");
  await page.getByLabel(/^Current password/).fill("A wrong synthetic password");
  await page.getByLabel(/^New password/).fill("A different long password 42!");
  await page
    .getByLabel("Confirm password", { exact: true })
    .fill("A different long password 42!");
  await page
    .getByRole("button", { name: "Change password", exact: true })
    .click();
  await expect(page.getByRole("alert")).toContainText("incorrect");
  await expect(
    page.getByRole("heading", { name: "Your account", exact: true }),
  ).toBeVisible();
  const menu = page.locator(".account-menu");
  await menu.locator("summary").click();
  await expect(menu).toHaveAttribute("open", "");
  await page
    .getByRole("heading", { name: "Your account", exact: true })
    .click();
  await expect(menu).not.toHaveAttribute("open", "");
  await menu.locator("summary").click();
  await page.keyboard.press("Escape");
  await expect(menu).not.toHaveAttribute("open", "");
  await expect(menu.locator("summary")).toBeFocused();
  await menu.locator("summary").click();
  await page.keyboard.press("Control+k");
  await expect(
    page.getByRole("dialog", { name: "Search CGP", exact: true }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(menu).not.toHaveAttribute("open", "");
  const auth = (await (
    await page.request.get("/api/auth/me")
  ).json()) as AuthResponse;
  await page.goto(`/players/${auth.account!.id}`);
  await expect(
    page.getByRole("heading", { name: "BrowserŁukasz", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("<script>window.bad = true</script> A player biography.", {
      exact: true,
    }),
  ).toBeVisible();
  expect(await page.evaluate(() => "bad" in window)).toBe(false);
  await expect(
    page.getByText("This player has not added gaming details yet."),
  ).toBeVisible();
  await page.goto("/account");
  await page.getByLabel("Main CS2 role").selectOption("igl");
  await expect(page.getByRole("combobox", { name: /level/i })).toHaveCount(0);
  await page.getByRole("checkbox", { name: "Evenings" }).check();
  await page.getByRole("checkbox", { name: "Polish" }).check();
  await page.getByRole("checkbox", { name: "English" }).check();
  await page
    .getByRole("button", { name: "Save gaming profile", exact: true })
    .click();
  await expect(page.getByRole("status")).toContainText("Gaming profile saved.");
  await page.goto(`/players/${auth.account!.id}`);
  const gaming = page.locator(".profile-gaming");
  await expect(gaming).toContainText("Self-declared");
  await expect(gaming).toContainText("In-game leader");
  await expect(gaming).toContainText("Evenings");
  await expect(gaming.locator(".gaming-tags span")).toHaveText([
    "Evenings",
    "English",
    "Polish",
  ]);
  await page.screenshot({ path: info.outputPath("profile.png") });
});

test("disables all gaming profile controls while a save is pending", async ({
  browser,
}) => {
  const user = await createUser(browser, "GamingSavePlayer");
  const { page, context } = user;
  let releaseSave: () => void = () => {};
  let saveStarted: () => void = () => {};
  const held = new Promise<void>((resolve) => {
    releaseSave = resolve;
  });
  const started = new Promise<void>((resolve) => {
    saveStarted = resolve;
  });
  try {
    await page.goto("/account");
    const form = page.locator(".gaming-panel");
    const role = form.getByLabel("Main CS2 role");
    await role.selectOption("igl");
    await form.getByRole("checkbox", { name: "Evenings" }).check();
    await form.getByRole("checkbox", { name: "Polish" }).check();
    await page.route("**/api/account/gaming", async (route) => {
      const response = await route.fetch();
      saveStarted();
      await held;
      await route.fulfill({ response });
    });
    await form.getByRole("button", { name: "Save gaming profile" }).click();
    await started;
    await expect(role).toBeDisabled();
    for (const checkbox of await form.getByRole("checkbox").all()) {
      await expect(checkbox).toBeDisabled();
    }
    await expect(form.getByRole("button", { name: "Saving…" })).toBeDisabled();
    releaseSave();
    await expect(form.getByRole("status")).toHaveText("Gaming profile saved.");
    await expect(role).toBeEnabled();
    await expect(role).toHaveValue("igl");
    await expect(
      form.getByRole("checkbox", { name: "Evenings" }),
    ).toBeChecked();
    await expect(
      form.getByRole("checkbox", { name: "Evenings" }),
    ).toBeEnabled();
    await expect(form.getByRole("checkbox", { name: "Polish" })).toBeChecked();
    await expect(form.getByRole("checkbox", { name: "Polish" })).toBeEnabled();
    await expect(
      form.getByRole("button", { name: "Save gaming profile" }),
    ).toBeEnabled();
  } finally {
    releaseSave();
    await context.close();
  }
});

test("clears old account state across tabs and ignores a save response arriving after logout", async ({
  browser,
}) => {
  const a = await createUser(browser, "SessionAlice");
  const b = await createUser(browser, "SessionBob");
  const otherTab = await a.context.newPage();
  let releaseSave: () => void = () => {};
  let saveStarted: () => void = () => {};
  const held = new Promise<void>((resolve) => {
    releaseSave = resolve;
  });
  const started = new Promise<void>((resolve) => {
    saveStarted = resolve;
  });
  try {
    await a.page.goto("/account");
    await otherTab.goto("/account");
    await expect(otherTab.getByLabel(/^Username/)).toHaveValue("SessionAlice");
    await a.page.route("**/api/account", async (route) => {
      const response = await route.fetch();
      saveStarted();
      await held;
      await route.fulfill({ response }).catch(() => {});
    });
    await a.page
      .getByLabel(/^About you/)
      .fill("This belongs only to SessionAlice.");
    await a.page
      .getByRole("button", { name: "Save changes", exact: true })
      .click();
    await started;
    await a.page.locator('summary[aria-label="Your account"]').click();
    await a.page.getByRole("button", { name: "Sign out", exact: true }).click();
    await expect(
      a.page
        .getByRole("banner")
        .getByRole("link", { name: "Sign in", exact: true }),
    ).toBeVisible();
    await expect(otherTab.getByLabel(/^Username/)).toHaveCount(0);
    await otherTab.goto("/login");
    await otherTab
      .getByLabel("Username or email", { exact: true })
      .fill(b.account.username);
    await otherTab.getByLabel("Password", { exact: true }).fill(password);
    await otherTab
      .getByRole("button", { name: "Sign in", exact: true })
      .click();
    await expect(otherTab.getByLabel(/^Username/)).toHaveValue("SessionBob");
    await expect(
      a.page.locator('summary[aria-label="Your account"]'),
    ).toBeVisible();
    releaseSave();
    await a.page.locator('summary[aria-label="Your account"]').click();
    await a.page
      .getByRole("link", { name: "Your account", exact: true })
      .click();
    await expect(a.page.getByLabel(/^Username/)).toHaveValue("SessionBob");
    await expect(a.page.getByLabel(/^About you/)).toHaveValue("");
    await expect(
      a.page.getByText("This belongs only to SessionAlice.", { exact: true }),
    ).toHaveCount(0);
  } finally {
    releaseSave();
    await Promise.allSettled([a.context.close(), b.context.close()]);
  }
});

test("shows flag choices and keeps language and region independent with keyboard controls", async ({
  page,
}, info) => {
  await page.goto("/");
  await page
    .getByRole("banner")
    .getByRole("button", { name: "Language & region", exact: true })
    .click();
  const dialog = page.getByRole("dialog", {
    name: "Language & region",
    exact: true,
  });
  await expectClearBackdrop(dialog);
  const language = dialog.getByRole("combobox", {
    name: "Language",
    exact: true,
  });
  await language.click();
  await expect(
    page.getByRole("option", { name: "English", exact: true }).locator("img"),
  ).toBeVisible();
  await page.screenshot({ path: info.outputPath("language-flags.png") });
  await page.keyboard.press("Escape");
  await expect(dialog).toBeVisible();
  await expect(language).toHaveAttribute("aria-expanded", "false");
  await language.focus();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await expect(page.locator("html")).toHaveAttribute("lang", "pl");
  const region = page.getByRole("combobox", { name: "Region", exact: true });
  await region.focus();
  await page.keyboard.press("p");
  await expect(
    page.getByRole("option", { name: "Polska", exact: true }),
  ).toHaveAttribute("data-active", "true");
  await page.keyboard.press("Enter");
  await expect(region.locator("img")).toHaveAttribute("src", "/flags/pl.svg");
  await region.click();
  await page.screenshot({ path: info.outputPath("region-flags.png") });
  await page
    .getByRole("option", { name: "Stany Zjednoczone", exact: true })
    .click();
  await expect(region.locator("img")).toHaveAttribute("src", "/flags/us.svg");
  await expect(page.locator("html")).toHaveAttribute("lang", "pl");
  const preferences = await page.evaluate(() =>
    JSON.parse(localStorage.getItem("cgp.preferences")!),
  );
  expect(preferences).toMatchObject({ language: "pl", region: "US" });
  await region.click();
  await page.locator(".locale-settings > p").click();
  await expect(region).toHaveAttribute("aria-expanded", "false");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("lang", "pl");
  await page
    .getByRole("contentinfo")
    .getByRole("button", { name: "Szukaj w CGP", exact: true })
    .click();
  const search = page.getByRole("dialog", {
    name: "Szukaj w CGP",
    exact: true,
  });
  await expect(
    search.getByRole("tab", { name: "Drużyny", exact: true }),
  ).toBeEnabled();
  await expect(
    search.getByRole("tab", { name: "Turnieje", exact: true }),
  ).toBeDisabled();
  await expect(
    search.getByText("Wyszukiwanie turniejów będzie dostępne później.", {
      exact: true,
    }),
  ).toBeVisible();
  await search.getByRole("tab", { name: "Drużyny", exact: true }).click();
  await expect(
    search.getByText("Wyszukaj drużynę po nazwie lub tagu.", { exact: true }),
  ).toBeVisible();
  await search
    .getByRole("textbox", { name: "Szukaj w CGP", exact: true })
    .fill("przykladowa-druzyna");
  await expect(search.getByRole("alert")).toHaveText(
    "Zaloguj się, aby kontynuować.",
  );
});

test("changes language without losing a registration draft", async ({
  page,
}) => {
  await page.goto("/register");
  await page.getByLabel(/^Username/).fill("DraftPlayer");
  await page
    .getByRole("banner")
    .getByRole("button", { name: "Language & region", exact: true })
    .click();
  const dialog = page.getByRole("dialog", {
    name: "Language & region",
    exact: true,
  });
  await dialog.getByRole("combobox", { name: "Language", exact: true }).click();
  await page.getByRole("option", { name: "Polski", exact: true }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Zamknij", exact: true })
    .first()
    .click();
  await expect(page.locator("html")).toHaveAttribute("lang", "pl");
  await expect(page.getByRole("contentinfo")).toContainText(
    "Wszelkie prawa zastrzeżone.",
  );
  await expect(
    page.getByText("Użyj 8–128 znaków. Spacje i menedżery haseł są dozwolone."),
  ).toBeVisible();
  await expect(page.getByLabel(/^Nazwa użytkownika/)).toHaveValue(
    "DraftPlayer",
  );
  await expect(
    page.getByRole("button", { name: "Utwórz konto", exact: true }),
  ).toBeVisible();
});

test("publishes home updates and lets administrators manage older posts with retry feedback", async ({
  browser,
  page,
}, info) => {
  const admin = await createUser(browser, "BrowserNewsAdmin");
  const featuredTitle = "A".repeat(120);
  const secondaryTitle = "B".repeat(120);
  const bannerUrl = "https://example.com/banner.jpg";
  const archived = Array.from({ length: 50 }, (_, index) => ({
    id: crypto.randomUUID(),
    title: index === 49 ? secondaryTitle : `Archive update ${index + 1}`,
    createdAt: new Date(Date.UTC(2026, 0, 1, 0, 0, index)).toISOString(),
  }));
  const oldest = archived[0];
  try {
    for (const context of [page.context(), admin.context]) {
      await context.route(bannerUrl, (route) =>
        route.fulfill({
          path: "public/brand/favicon.png",
          contentType: "image/png",
        }),
      );
    }
    sql(`UPDATE users SET is_admin = 1 WHERE id = '${admin.account.id}';
      INSERT INTO posts (id, author_id, title, body, created_at, updated_at) VALUES ${archived
        .map(
          (post) =>
            `('${post.id}', '${admin.account.id}', '${post.title}', 'Synthetic archived update.', '${post.createdAt}', '${post.createdAt}')`,
        )
        .join(",")};`);
    await admin.page.goto("/admin");
    const panel = admin.page.locator(".admin-panel");
    const cards = panel.getByRole("article");
    const loadMore = panel.getByRole("button", {
      name: "Load more",
      exact: true,
    });
    await admin.page
      .getByRole("button", { name: "Updates", exact: true })
      .click();
    await expect(cards).toHaveCount(25);
    await panel
      .getByRole("button", { name: "New update", exact: true })
      .click();
    const editor = admin.page.getByRole("dialog", {
      name: "New update",
      exact: true,
    });
    await expectPaddedDialogForm(editor);
    await admin.page.screenshot({ path: info.outputPath("update-dialog.png") });
    await editor.getByLabel("Title", { exact: true }).fill(featuredTitle);
    await editor
      .getByLabel("Body", { exact: true })
      .fill("A synthetic public update.");
    const banner = editor.getByRole("textbox", { name: "Banner image URL" });
    const save = editor.getByRole("button", {
      name: "Save changes",
      exact: true,
    });
    await banner.fill("https://a");
    await expect(banner).toHaveAttribute("aria-invalid", "true");
    await expect(save).toBeDisabled();
    await banner.fill("HTTPS://example.com/banner.jpg");
    await expect(banner).toHaveAttribute("aria-invalid", "false");
    await expect(save).toBeEnabled();
    await editor.getByRole("button", { name: "Remove banner" }).click();
    await expect(banner).toHaveValue("");
    await banner.fill(bannerUrl);
    await save.click();
    await expect(
      panel.getByText("Update saved.", { exact: true }),
    ).toBeVisible();
    await expect(cards).toHaveCount(25);

    await page.goto("/");
    const news = page.locator("#updates");
    const story = news.getByRole("article").first();
    const choices = news.getByRole("list", { name: "Choose a story" }).first();
    const latestTitles = [
      featuredTitle,
      secondaryTitle,
      archived[48].title,
      archived[47].title,
    ];
    for (const title of latestTitles) {
      await choices
        .getByRole("button", { name: new RegExp(title + "$") })
        .click();
      await expect(
        story.getByRole("heading", { name: title, exact: true }),
      ).toBeVisible();
    }
    await choices
      .getByRole("button", { name: new RegExp(featuredTitle + "$") })
      .click();
    await expect(story.locator(`img[src="${bannerUrl}"]`)).toBeVisible();
    await expect(news.getByText(oldest.title, { exact: true })).toHaveCount(0);
    await page.screenshot({ path: info.outputPath("home-updates.png") });
    await page.setViewportSize({ width: 320, height: 740 });
    await expectNoHorizontalOverflow(
      page,
      news,
      story,
      story.getByRole("heading", { name: featuredTitle, exact: true }),
    );
    await page.screenshot({ path: info.outputPath("home-updates-mobile.png") });
    await story.getByRole("link", { name: featuredTitle, exact: true }).click();
    await expect(
      page.getByRole("heading", { name: featuredTitle }),
    ).toBeVisible();
    await expect(page.locator(`main img[src="${bannerUrl}"]`)).toBeVisible();
    const publicPost = `**/api/posts/${oldest.id}`;
    await page.route(publicPost, (route) =>
      route.fulfill({
        status: 503,
        json: { error: { code: "SERVICE_UNAVAILABLE" } },
      }),
    );
    await page.goto(`/news/post-${oldest.id}`);
    await expect(page.getByRole("alert")).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Story not found" }),
    ).toHaveCount(0);
    await page.unroute(publicPost);
    await page.getByRole("button", { name: /try again/i }).click();
    await expect(
      page.getByRole("heading", { name: oldest.title, exact: true }),
    ).toBeVisible();

    const adminViewport = admin.page.viewportSize()!;
    await admin.page.setViewportSize({ width: 320, height: 740 });
    const featuredCard = cards.filter({
      has: admin.page.getByText(featuredTitle, { exact: true }),
    });
    await expectNoHorizontalOverflow(
      admin.page,
      panel,
      featuredCard,
      featuredCard.getByText(featuredTitle, { exact: true }),
    );
    await admin.page.screenshot({
      path: info.outputPath("admin-updates-mobile.png"),
    });
    await admin.page.setViewportSize(adminViewport);

    await loadMore.click();
    await expect(cards).toHaveCount(50);
    await loadMore.click();
    await expect(cards).toHaveCount(51);
    await expect(loadMore).toHaveCount(0);
    const oldestCard = cards.filter({
      has: admin.page.getByText(oldest.title, { exact: true }),
    });
    await oldestCard
      .getByRole("button", { name: "Edit update", exact: true })
      .click();
    const edit = admin.page.getByRole("dialog", {
      name: "Edit update",
      exact: true,
    });
    await expectPaddedDialogForm(edit);
    await edit
      .getByRole("textbox", { name: "Body", exact: true })
      .fill("Edited archive update.");
    await edit
      .getByRole("button", { name: "Save changes", exact: true })
      .click();
    await expect(
      panel.getByText("Update saved.", { exact: true }),
    ).toBeVisible();
    await expect(cards).toHaveCount(25);
    await loadMore.click();
    await expect(cards).toHaveCount(50);
    await loadMore.click();
    await expect(cards).toHaveCount(51);
    await expect(
      oldestCard.getByText("Edited archive update.", { exact: true }),
    ).toBeVisible();

    const postUrl = `**/api/admin/posts/${oldest.id}`;
    await admin.page.route(postUrl, async (route) => {
      if (route.request().method() === "DELETE") {
        await route.fulfill({
          status: 503,
          json: { error: { code: "SERVICE_UNAVAILABLE" } },
        });
      } else {
        await route.continue();
      }
    });
    await oldestCard
      .getByRole("button", { name: "Delete", exact: true })
      .click();
    await expect(oldestCard.getByRole("alert")).toHaveText(
      "This action is currently unavailable.",
    );
    await expect(
      oldestCard.getByText("Edited archive update.", { exact: true }),
    ).toBeVisible();
    await admin.page.unroute(postUrl);
    await oldestCard
      .getByRole("button", { name: "Delete", exact: true })
      .click();
    await expect(
      panel.getByText("Update deleted.", { exact: true }),
    ).toBeVisible();
    await expect(cards).toHaveCount(25);
    await loadMore.click();
    await expect(cards).toHaveCount(50);
    await expect(loadMore).toHaveCount(0);
    await expect(oldestCard).toHaveCount(0);
    await page.reload();
    await expect(
      page.getByRole("heading", { name: "Story not found" }),
    ).toBeVisible();
  } finally {
    sql(`DELETE FROM posts WHERE author_id = '${admin.account.id}'`);
    await admin.context.close();
  }
});

test("shows feed failures and opens a labeled sample story without reading posts", async ({
  page,
}) => {
  const feedUrl = "**/api/posts";
  await page.route(feedUrl, (route) =>
    route.fulfill({
      status: 503,
      json: { error: { code: "SERVICE_UNAVAILABLE" } },
    }),
  );
  await page.goto("/");
  const news = page.locator("#updates");
  await expect(news.getByRole("alert")).toBeVisible();
  await page.unroute(feedUrl);
  await news.getByRole("button", { name: /try again/i }).click();
  await expect(
    news.getByRole("list", { name: "Choose a story" }).first(),
  ).toBeVisible();
  await expect(news.getByRole("alert")).toHaveCount(0);

  const postReads: string[] = [];
  page.on("request", (request) => {
    const path = new URL(request.url()).pathname;
    if (path === "/api/posts" || path.startsWith("/api/posts/"))
      postReads.push(path);
  });
  await page.goto("/news/winter-cup-final-four");
  const article = page.getByRole("main");
  await expect(article.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(
    article.locator("header").getByText(/sample story/i),
  ).toBeVisible();
  expect(postReads).toEqual([]);
});

test("uses a renamed showcase team in standings, bracket controls and accessible match links", async ({
  page,
}) => {
  await page.goto("/teams/polar-echo");
  await page
    .getByRole("group", { name: "Preview mode" })
    .getByRole("button", { name: "Admin", exact: true })
    .click();
  await page.getByRole("button", { name: "Edit team" }).click();
  const dialog = page.getByRole("dialog", { name: "Edit team" });
  await dialog.getByLabel("Team name").fill("Polar Aurora");
  await dialog.getByLabel("Tag", { exact: true }).fill("AURA");
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await expect(
    page.getByRole("heading", { name: "Polar Aurora" }),
  ).toBeVisible();

  await page.goto("/rankings");
  await page
    .getByRole("searchbox", { name: "Search teams by name or tag" })
    .fill("AURA");
  await expect(
    page.getByRole("table").getByRole("link", { name: /Polar Aurora/ }),
  ).toBeVisible();
  await page.goto("/tournaments/valorant-showdown");
  await page.getByRole("button", { name: "Bracket", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "AURA", exact: true }),
  ).toBeVisible();

  await page.goto("/tournaments/sunday-micro");
  await page.getByRole("button", { name: "Bracket", exact: true }).click();
  await expect(
    page.getByRole("table").getByRole("link", { name: "Polar Aurora" }),
  ).toBeVisible();
  const match = page.getByRole("link", {
    name: "Open match between Polar Aurora and Neon Havoc",
    exact: true,
  });
  await expect(match).toContainText("Polar Aurora");
  await match.click();
  await expect(
    page.locator(".scoreboard").getByRole("link", { name: "Polar Aurora" }),
  ).toHaveAttribute("href", "/teams/polar-echo");
  await expect(
    page.getByRole("heading", { name: "Polar Aurora" }),
  ).toBeVisible();
});

test("removes a deleted showcase team from promotions, article links and its direct profile", async ({
  page,
}) => {
  const teamPath = "/teams/nova-strike";
  await page.goto(teamPath);
  const preview = page.getByRole("group", { name: "Preview mode" });
  await preview.getByRole("button", { name: "Admin", exact: true }).click();
  await page.getByRole("button", { name: "Delete team" }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Delete now" })
    .click();
  await expect(page).toHaveURL(/\/teams$/);
  const teamLink = page.locator(`main a[href="${teamPath}"]`);
  const otherLink = page.locator('main a[href="/teams/crimson-wolves"]');
  for (const path of [
    "/teams",
    "/",
    "/rankings",
    "/news/winter-cup-final-four",
  ]) {
    await page.goto(path);
    await expect(otherLink.first()).toBeVisible();
    await expect(teamLink).toHaveCount(0);
  }
  await page.goto("/tournaments/winter-cup");
  await page.getByRole("button", { name: "Teams", exact: true }).click();
  await expect(otherLink.first()).toBeVisible();
  await expect(teamLink).toHaveCount(0);
  for (const tab of ["Bracket", "Matches"]) {
    await page.getByRole("button", { name: tab, exact: true }).click();
    await expect(
      page.locator('a[href="/matches/winter-cup~r1~m2"]'),
    ).toBeVisible();
    await expect(
      page.locator('a[href="/matches/winter-cup~r1~m1"]'),
    ).toHaveCount(0);
    await expect(page.getByText("Nova Strike", { exact: true })).toHaveCount(0);
  }
  for (const path of ["/matches/m1", "/matches/winter-cup~r1~m1"]) {
    await page.goto(path);
    await expect(
      page.getByRole("heading", { name: "This match does not exist." }),
    ).toBeVisible();
  }
  await page.goto(teamPath);
  await expect(
    page.getByRole("heading", { name: "Team not found" }),
  ).toBeVisible();
  await preview.getByRole("button", { name: "Reset demo data" }).click();
  await expect(
    page.getByRole("heading", { name: "Nova Strike" }),
  ).toBeVisible();
});

test("approves a new team, shows its roster to signed-in players and opens the recruitment preview", async ({
  browser,
  page: guestPage,
}, info) => {
  const captain = await createUser(browser, "BrowserCaptain");
  const viewer = await createUser(browser, "RosterViewer");
  const moderator = await createUser(browser, "RosterModerator");
  const page = viewer.page;
  const teamName = "Browser" + "T".repeat(25);
  try {
    await captain.page.goto("/teams");
    await captain.page
      .locator(".section-toolbar")
      .getByRole("button", { name: "Create team", exact: true })
      .click();
    const create = captain.page.getByRole("dialog", {
      name: "Create team",
      exact: true,
    });
    await expectPaddedDialogForm(create);
    await captain.page.screenshot({
      path: info.outputPath("team-create-dialog.png"),
    });
    await create.getByLabel(/^Team name/).fill(teamName);
    await create.getByLabel(/^Tag/).fill("BRT");
    await create
      .getByRole("group", { name: "Game" })
      .getByText("Valorant")
      .click();
    await create
      .getByRole("button", { name: "Create team", exact: true })
      .click();
    await expect(captain.page).toHaveURL(/\/teams\/[a-f0-9-]+$/);
    await expect(
      captain.page.getByRole("heading", { name: teamName, exact: true }),
    ).toBeVisible();
    const teamPath = new URL(captain.page.url()).pathname;
    await guestPage.goto(teamPath);
    await expect(
      guestPage.getByRole("heading", { name: "Sign in to browse teams" }),
    ).toBeVisible();
    await page.goto(teamPath);
    await expect(
      page.getByRole("heading", { name: "Team not found" }),
    ).toBeVisible();
    sql(`UPDATE users SET is_admin = 1 WHERE id = '${moderator.account.id}'`);
    await moderator.page.goto("/admin");
    await moderator.page
      .getByRole("button", { name: "Teams", exact: true })
      .click();
    await moderator.page
      .locator("article")
      .filter({ hasText: teamName })
      .getByRole("button", { name: "Approve", exact: true })
      .click();
    await expect(
      moderator.page.getByText("Team approved.", { exact: true }),
    ).toBeVisible();
    const extraTeams = Array.from({ length: 21 }, (_, index) => ({
      id: crypto.randomUUID(),
      name: `Browser Search ${String(index + 1).padStart(2, "0")}`,
      tag: `BS${String(index + 1).padStart(2, "0")}`,
    }));
    sql(
      `INSERT INTO teams (id, name, name_key, tag, tag_key, captain_id, created_at, status) VALUES ${extraTeams
        .map(
          (team) =>
            `('${team.id}', '${team.name}', '${team.name.toLowerCase()}', '${team.tag}', '${team.tag.toLowerCase()}', '${captain.account.id}', '2026-01-01T12:00:00.000Z', 'approved')`,
        )
        .join(
          ",",
        )}; INSERT INTO team_members (team_id, user_id, role) VALUES ${extraTeams
        .map((team) => `('${team.id}', '${captain.account.id}', 'captain')`)
        .join(",")};`,
    );
    await page.goto("/teams");
    const directory = page.getByRole("main");
    const directorySearch = directory.getByRole("textbox", {
      name: "Search teams by name or tag",
      exact: true,
    });
    const directoryTeams = directory.locator(".entity-list").getByRole("link");
    const directoryMore = directory.getByRole("button", {
      name: "Load more",
      exact: true,
    });
    await directorySearch.fill("browser");
    await expect(directoryTeams).toHaveCount(20);
    await directory
      .getByRole("button", { name: "Valorant", exact: true })
      .click();
    await expect(directoryTeams).toHaveCount(1);
    await expect(directoryTeams.first()).toContainText(teamName);
    await expect(directoryTeams.first()).toContainText("Valorant");
    await directory.getByRole("button", { name: "All", exact: true }).click();
    await expect(directoryTeams).toHaveCount(20);
    await directoryMore.click();
    await expect(directoryTeams).toHaveCount(22);
    await expect(directoryMore).toHaveCount(0);
    await directorySearch.fill("bs01");
    await expect(directoryTeams).toHaveCount(1);
    await expect(directoryTeams.first()).toContainText("Browser Search 01");
    await directorySearch.fill("unmatched tag");
    await expect(
      directory.getByText("No teams match your search.", { exact: true }),
    ).toBeVisible();
    await directory
      .getByRole("button", { name: "Clear search", exact: true })
      .click();
    await expect(directoryTeams).toHaveCount(20);
    await directorySearch.fill("brt");
    await expect(directoryTeams).toHaveCount(1);
    await expect(directoryTeams.first()).toContainText(teamName);
    await expect(directoryTeams.first()).toContainText(/1 member\b/);
    await page.screenshot({
      path: info.outputPath("team-directory-search.png"),
    });
    await page.setViewportSize({ width: 320, height: 740 });
    await expectNoHorizontalOverflow(
      page,
      directoryTeams.first(),
      directoryTeams.first().getByText(teamName, { exact: true }),
    );
    await directoryTeams.first().click();
    await expect(page.locator(".team-header .game-chip")).toHaveText(
      "Valorant",
    );
    const teamHeading = page.getByRole("heading", {
      name: teamName,
      exact: true,
    });
    await expect(
      page.getByRole("heading", { name: "Roster", exact: true }),
    ).toBeVisible();
    await expectNoHorizontalOverflow(
      page,
      page.locator(".team-header"),
      teamHeading,
    );
    const member = page.getByRole("link", { name: /BrowserCaptain/ });
    await expect(member).toContainText("Captain");
    await expect(member).toHaveAttribute(
      "href",
      `/players/${captain.account.id}`,
    );
    await page.screenshot({ path: info.outputPath("public-team-mobile.png") });
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.screenshot({ path: info.outputPath("public-team.png") });

    await page
      .getByRole("navigation", { name: "Main navigation" })
      .getByRole("link", { name: "Home", exact: true })
      .click();
    const searchTrigger = page
      .getByRole("banner")
      .getByRole("button", { name: "Search CGP", exact: true });
    const globalSearch = page.getByRole("dialog", {
      name: "Search CGP",
      exact: true,
    });
    const globalInput = globalSearch.getByRole("textbox", {
      name: "Search CGP",
      exact: true,
    });
    await searchTrigger.click();
    await expect(globalInput).toBeFocused();
    await searchTrigger.click();
    await expect(globalSearch).toHaveCount(0);
    await searchTrigger.click();
    await expect(globalInput).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(globalSearch).toHaveCount(0);
    await expect(searchTrigger).toBeFocused();
    await searchTrigger.click();
    const playerResults = globalSearch.getByRole("region", {
      name: "Players",
      exact: true,
    });
    const teamResults = globalSearch.getByRole("region", {
      name: "Teams",
      exact: true,
    });
    const teamLink = teamResults.getByRole("link", {
      name: `View team ${teamName} (BRT)`,
      exact: true,
    });
    await globalInput.fill("browser");
    await expect(
      playerResults.getByRole("link", {
        name: "View profile for BrowserCaptain",
        exact: true,
      }),
    ).toBeVisible();
    await expect(teamResults.getByRole("link")).toHaveCount(20);
    await expect(teamLink).toBeVisible();
    await teamResults
      .getByRole("button", { name: "Load more", exact: true })
      .click();
    await expect(teamResults.getByRole("link")).toHaveCount(22);
    await globalSearch
      .getByRole("tab", { name: "Players", exact: true })
      .click();
    await expect(teamResults).toHaveCount(0);
    await expect(
      playerResults.getByRole("link", {
        name: "View profile for BrowserCaptain",
        exact: true,
      }),
    ).toBeVisible();
    await globalSearch.getByRole("tab", { name: "Teams", exact: true }).click();
    await expect(playerResults).toHaveCount(0);
    await expect(teamResults.getByRole("link")).toHaveCount(22);
    await globalInput.fill("unmatched tag");
    await expect(
      teamResults.getByText("No teams found.", { exact: true }),
    ).toBeVisible();
    await globalInput.fill("brt");
    await expect(teamResults.getByRole("link")).toHaveCount(1);
    await expect(teamLink).toBeVisible();
    await expect(teamLink).toContainText(/1 member\b/);
    await page.screenshot({ path: info.outputPath("team-global-search.png") });
    await page.setViewportSize({ width: 320, height: 740 });
    await expectNoHorizontalOverflow(
      page,
      globalSearch,
      globalSearch.locator(".search-input-wrap"),
      teamLink,
    );
    await teamLink.click();
    await expect(globalSearch).toHaveCount(0);
    await expect(page).toHaveURL(`${origin}${teamPath}`);

    await captain.page.goto("/recruitment");
    await captain.page
      .locator(".section-toolbar")
      .getByRole("button", { name: "Create listing", exact: true })
      .click();
    const listing = captain.page.getByRole("dialog", {
      name: "Create listing",
      exact: true,
    });
    await expectPaddedDialogForm(listing);
    await captain.page.screenshot({
      path: info.outputPath("listing-dialog.png"),
    });
    const close = listing
      .getByRole("button", { name: "Close", exact: true })
      .last();
    await close.click();
    await expect(listing).toHaveCount(0);
    await captain.page
      .locator(".section-toolbar")
      .getByRole("button", { name: "Create listing", exact: true })
      .click();
    await captain.page.setViewportSize({ width: 320, height: 560 });
    await expectPaddedDialogForm(listing);
    const listingForm = listing.locator(".form-stack");
    expect(
      await listingForm.evaluate(
        (element) => element.scrollHeight > element.clientHeight,
      ),
    ).toBe(true);
    const header = listing.locator(".dialog-header");
    const headerBefore = await header.boundingBox();
    await listing
      .getByRole("textbox", { name: "Description", exact: true })
      .fill("short");
    await listing
      .getByRole("spinbutton", { name: "Level", exact: true })
      .fill("11");
    expect(
      await listingForm.evaluate(
        (element) => !(element as HTMLFormElement).checkValidity(),
      ),
    ).toBe(true);
    await close.scrollIntoViewIfNeeded();
    const headerAfter = await header.boundingBox();
    expect(headerAfter?.y).toBe(headerBefore?.y);
    await captain.page.screenshot({
      path: info.outputPath("listing-dialog-mobile.png"),
    });
    await close.click();
    await expect(listing).toHaveCount(0);

    sql(
      `UPDATE users SET banned_at = '2026-01-01T12:00:00.000Z', ban_reason = 'Synthetic moderation' WHERE id = '${captain.account.id}';`,
    );
    try {
      await page.goto(teamPath);
      await expect(teamHeading).toBeVisible();
      await expect(
        page.getByText("Captain unavailable", { exact: false }),
      ).toBeVisible();
      await expect(
        page.getByText("No public roster members.", { exact: true }),
      ).toBeVisible();
      await expect(member).toHaveCount(0);
      await page.goto("/teams");
      await directorySearch.fill("brt");
      await expect(directoryTeams).toHaveCount(1);
      await expect(directoryTeams.first()).toContainText("Captain unavailable");
      await expect(directoryTeams.first()).toContainText("0 members");
    } finally {
      sql(
        `UPDATE users SET banned_at = NULL, ban_reason = NULL WHERE id = '${captain.account.id}';`,
      );
    }
    await page.goto(teamPath);
    await expect(member).toHaveAttribute(
      "href",
      `/players/${captain.account.id}`,
    );
  } finally {
    await captain.context.close();
    await viewer.context.close();
    await moderator.context.close();
  }
});

test("shows team decision failures and refreshes the queue after a stale decision", async ({
  browser,
}) => {
  const captain = await createUser(browser, "QueueCaptain");
  const moderator = await createUser(browser, "QueueModerator");
  const submission = {
    name: "Queue Test Team",
    tag: "QUEUE",
    iconPixels: null,
  };
  try {
    const created = await captain.context.request.post(`${origin}/api/teams`, {
      headers: { Origin: origin, "X-CSRF-Token": captain.csrf },
      data: submission,
    });
    expect(created.status()).toBe(201);
    const { team } = await created.json();
    sql(`UPDATE users SET is_admin = 1 WHERE id = '${moderator.account.id}'`);
    const { page } = moderator;
    await page.goto("/admin");
    await page.getByRole("button", { name: "Teams", exact: true }).click();
    const card = page.getByRole("article").filter({ hasText: submission.name });
    const endpoint = `${origin}/api/admin/teams/${team.id}`;
    await page.route(
      `${endpoint}/approve`,
      (route) =>
        route.fulfill({
          status: 429,
          json: { error: { code: "RATE_LIMITED" } },
        }),
      { times: 1 },
    );
    await card.getByRole("button", { name: "Approve" }).click();
    await expect(page.getByRole("alert")).toHaveText(
      "Too many requests. Please wait and try again.",
    );
    await expect(card).toBeVisible();

    const decision = await moderator.context.request.post(
      `${endpoint}/approve`,
      {
        headers: { Origin: origin, "X-CSRF-Token": moderator.csrf },
        data: submission,
      },
    );
    expect(decision.status()).toBe(200);
    const [queue] = await Promise.all([
      page.waitForResponse(`${origin}/api/admin/teams/pending`),
      card.getByRole("button", { name: "Reject" }).click(),
    ]);
    expect(queue.status()).toBe(200);
    await expect(page.getByRole("alert")).toHaveText(
      "This submission changed. Check the current queue before making a decision.",
    );
    await expect(card).toHaveCount(0);

    await page.getByRole("link", { name: "Open team moderation" }).click();
    await expect(
      page.getByRole("heading", { name: "Team moderation" }),
    ).toBeVisible();
    const row = page.getByRole("row").filter({ hasText: submission.name });
    await row.getByRole("button", { name: "Suspend team" }).click();
    const dialog = page.getByRole("dialog", { name: "Suspend team" });
    await dialog
      .getByLabel("Reason (kept in the action log)")
      .fill("Review pending");
    await dialog.getByRole("button", { name: "Confirm" }).click();
    await expect(row.getByText("Suspended", { exact: true })).toBeVisible();
    await captain.page.goto(`/teams/${team.id}`);
    await expect(
      captain.page.getByRole("heading", { name: submission.name }),
    ).toBeVisible();
    await expect(
      captain.page.getByText("Suspended", { exact: true }),
    ).toBeVisible();
  } finally {
    await moderator.context.close();
    await captain.context.close();
  }
});

test("repeats an empty moderation search and retries the same action-log page", async ({
  browser,
}) => {
  const moderator = await createUser(browser, "ListModerator");
  try {
    sql(`UPDATE users SET is_admin = 1 WHERE id = '${moderator.account.id}'`);
    const { page } = moderator;
    await page.goto("/admin/moderation");
    const search = page.getByRole("searchbox", {
      name: "Search teams by name or tag",
    });
    await search.fill("No matching moderation team");
    await search.press("Enter");
    const empty = page.getByText("No teams match these filters.");
    await expect(empty).toBeVisible();
    await search.press("Enter");
    await expect(empty).toBeVisible();

    let attempts = 0;
    const entry = {
      actorUsername: "Example moderator",
      teamId: null,
      teamExists: false,
      teamName: "Former team",
      action: "delete",
      createdAt: "2026-01-01T10:00:00.000Z",
    };
    await page.route("**/api/admin/moderation/log*", async (route) => {
      const cursor = new URL(route.request().url()).searchParams.get("cursor");
      if (cursor === "2" && ++attempts === 1) {
        await route.fulfill({
          status: 503,
          json: { error: { code: "SERVICE_UNAVAILABLE" } },
        });
        return;
      }
      const next = cursor === "2";
      await route.fulfill({
        json: {
          entries: [
            {
              ...entry,
              id: next ? 1 : 2,
              reason: next ? "Older action" : "Recent action",
            },
          ],
          nextCursor: next ? null : "2",
        },
      });
    });
    await page.getByRole("button", { name: "Action log" }).click();
    await page.getByRole("button", { name: "Load more" }).click();
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page.getByText("Older action", { exact: true })).toBeVisible();
    await expect(page.getByText("Recent action", { exact: true })).toHaveCount(
      1,
    );
    expect(attempts).toBe(2);
  } finally {
    await moderator.context.close();
  }
});

test("delivers the selected alert deadline to the captain and accepts acknowledgement", async ({
  browser,
}) => {
  const captain = await createUser(browser, "AlertCaptain");
  const moderator = await createUser(browser, "AlertModerator");
  try {
    const teamName = "Alert Test Team";
    const created = await captain.context.request.post(`${origin}/api/teams`, {
      headers: { Origin: origin, "X-CSRF-Token": captain.csrf },
      data: { name: teamName, tag: "ALRT", iconPixels: null },
    });
    expect(created.status()).toBe(201);
    sql(`UPDATE users SET is_admin = 1 WHERE id = '${moderator.account.id}'`);
    const { page } = moderator;
    await page.goto("/admin/moderation");
    const row = page.getByRole("row").filter({ hasText: teamName });
    await row.getByRole("button", { name: "Send official alert" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Template").selectOption("roster");
    await dialog.getByLabel("Time to respond").selectOption("168");
    const message = await dialog
      .getByLabel("Message to the captain")
      .inputValue();
    expect(message).toContain("review the roster on your team profile");
    expect(message).toContain(
      "acknowledge this notice by the response deadline",
    );
    await dialog.getByRole("button", { name: "Send official alert" }).click();
    await expect(dialog).toHaveCount(0);

    await captain.page.goto("/");
    const banner = captain.page.getByRole("alert").filter({ hasText: message });
    await expect(banner).toBeVisible();
    const inbox = await captain.context.request.get(
      `${origin}/api/me/team-alerts`,
    );
    expect(inbox.status()).toBe(200);
    const { alerts } = await inbox.json();
    expect(alerts).toHaveLength(1);
    expect(
      Date.parse(alerts[0].deadlineAt) - Date.parse(alerts[0].createdAt),
    ).toBe(168 * 60 * 60 * 1000);
    await expect(banner).toContainText("Respond by");
    await banner.getByRole("button", { name: "I understand" }).click();
    await expect(banner).toHaveCount(0);
  } finally {
    await moderator.context.close();
    await captain.context.close();
  }
});

test("retries a committed UTC review and delivers one localized notice to the player", async ({
  browser,
}) => {
  const moderator = await createUser(
    browser,
    "ReviewModerator",
    "Europe/Warsaw",
  );
  const player = await createUser(browser, "ReviewPlayer");
  try {
    sql(`UPDATE users SET is_admin = 1 WHERE id = '${moderator.account.id}';
      UPDATE users SET language = 'pl', locale = 'pl-PL' WHERE id = '${player.account.id}'`);
    await moderator.page.goto("/admin");
    await moderator.page
      .getByRole("textbox", { name: "Search users" })
      .fill(player.account.username);
    await moderator.page
      .getByRole("row")
      .filter({ hasText: player.account.username })
      .getByRole("button", { name: "Schedule review" })
      .click();
    const form = moderator.page.getByRole("dialog", {
      name: "Schedule review",
    });
    const message = "Please join the scheduled review. 🎮";
    const meetingAt = "2030-07-12T09:30:00.000Z";
    await form.getByLabel("Meeting time (UTC)").fill("2030-07-12T09:30");
    const messageField = form.getByLabel("Message to player");
    const schedule = form.getByRole("button", { name: "Schedule review" });
    await messageField.fill("🎮a");
    await expect(schedule).toBeDisabled();
    await messageField.fill("🎮".repeat(800));
    await expect(messageField).toHaveValue("🎮".repeat(800));
    await expect(schedule).toBeEnabled();
    await messageField.fill(message);
    const reviewUrl = `${origin}/api/admin/users/${player.account.id}/review`;
    await moderator.page.route(
      reviewUrl,
      async (route) => {
        const committed = await route.fetch();
        expect(committed.status()).toBe(200);
        await route.abort("connectionreset");
      },
      { times: 1 },
    );
    await schedule.click();
    await expect(form.getByRole("alert")).toHaveText(
      "Could not connect to CGP. Check your connection and try again.",
    );
    await schedule.click();
    await expect(
      moderator.page.getByText("Review notice sent.", { exact: true }),
    ).toBeVisible();
    const records = JSON.parse(
      database(
        "execute",
        "cgp-local",
        "--json",
        "--command",
        `SELECT meeting_at, message FROM player_reviews WHERE target_user_id = '${player.account.id}'`,
      ),
    );
    expect(records[0].results).toEqual([{ meeting_at: meetingAt, message }]);

    await player.page.goto("/");
    await player.page
      .getByRole("button", { name: "Otwórz powiadomienia" })
      .click();
    await player.page
      .getByRole("dialog")
      .getByRole("button", { name: /Nowa wiadomość od: ReviewModerator/ })
      .click();
    const log = player.page.getByRole("log");
    await expect(log).toContainText("Termin spotkania (UTC)");
    await expect(log).toContainText("09:30");
    await expect(log.getByText(message, { exact: false })).toHaveCount(1);
  } finally {
    await moderator.context.close();
    await player.context.close();
  }
});

test("exchanges messages, reports evidence and moderates a user through separate accounts", async ({
  browser,
}, info) => {
  const a = await createUser(browser, "BrowserAlice");
  const b = await createUser(browser, "BrowserBob");
  const admin = await createUser(browser, "BrowserModerator");
  const contexts: BrowserContext[] = [a.context, b.context, admin.context];
  try {
    sql(`UPDATE users SET is_admin = 1 WHERE id = '${admin.account.id}';`);
    await a.page.goto(`/players/${b.account.id}`);
    await a.page
      .getByRole("button", { name: "Send message", exact: true })
      .click();
    const aDialog = a.page.getByRole("dialog", {
      name: "Messages",
      exact: true,
    });
    await expect(
      aDialog.getByRole("textbox", { name: "Message", exact: true }),
    ).toBeVisible();
    await expectClearBackdrop(aDialog);
    await aDialog
      .getByRole("textbox", { name: "Message", exact: true })
      .fill("Hello Bob, a real persisted message.");
    await aDialog
      .getByRole("button", { name: "Send message", exact: true })
      .click();
    await expect(
      aDialog
        .getByRole("log")
        .getByText("Hello Bob, a real persisted message.", { exact: true }),
    ).toBeVisible();
    await b.page.goto("/");
    await b.page
      .getByRole("button", { name: "Open notifications", exact: true })
      .click();
    await expectClearBackdrop(b.page.locator(".notification-dialog"));
    await b.page
      .getByRole("dialog")
      .getByRole("button", { name: /New message from BrowserAlice/ })
      .click();
    const bDialog = b.page.getByRole("dialog", {
      name: "Messages",
      exact: true,
    });
    await expect(
      bDialog
        .getByRole("log")
        .getByText("Hello Bob, a real persisted message.", { exact: true }),
    ).toBeVisible();
    await bDialog
      .getByRole("textbox", { name: "Message", exact: true })
      .fill("Hello Alice, received.");
    await bDialog
      .getByRole("button", { name: "Send message", exact: true })
      .click();
    await a.page.bringToFront();
    await expect(
      aDialog
        .getByRole("log")
        .getByText("Hello Alice, received.", { exact: true }),
    ).toBeVisible({ timeout: 15000 });
    await b.page.bringToFront();
    await bDialog
      .getByRole("button", { name: "Report message", exact: true })
      .click();
    const report = b.page.getByRole("dialog", {
      name: "Report a player",
      exact: true,
    });
    await report
      .getByLabel("Reason", { exact: true })
      .fill("Synthetic moderation report for testing.");
    await report
      .getByRole("button", { name: "Submit report", exact: true })
      .click();
    await expect(report.getByRole("status")).toContainText("Report submitted");
    await report
      .getByRole("button", { name: "Close", exact: true })
      .first()
      .click();
    await bDialog
      .getByRole("button", { name: "Block player", exact: true })
      .click();
    await expect(
      bDialog.getByText("Messaging is unavailable while a block is active.", {
        exact: true,
      }),
    ).toBeVisible();
    await bDialog
      .getByRole("button", { name: "Unblock player", exact: true })
      .click();
    await expect(
      bDialog.getByRole("textbox", { name: "Message", exact: true }),
    ).toBeVisible();
    await closeChat(b.page);
    await admin.page.goto("/admin");
    await admin.page
      .getByRole("button", { name: "Reports", exact: true })
      .click();
    await expect(
      admin.page.getByText("Synthetic moderation report for testing.", {
        exact: true,
      }),
    ).toBeVisible();
    await admin.page.getByText("Reported message", { exact: true }).click();
    await expect(
      admin.page.getByText("Hello Bob, a real persisted message.", {
        exact: true,
      }),
    ).toBeVisible();
    await admin.page
      .getByRole("button", { name: "Resolve report", exact: true })
      .click();
    const resolution = admin.page.getByRole("dialog", {
      name: "Resolve report",
      exact: true,
    });
    await resolution.getByRole("textbox").fill("Reviewed synthetic evidence.");
    await resolution
      .getByRole("button", { name: "Resolve report", exact: true })
      .click();
    await expect(resolution).toHaveCount(0);
    await admin.page
      .getByRole("button", { name: "Users", exact: true })
      .click();
    await admin.page
      .getByRole("textbox", { name: "Search users", exact: true })
      .fill("BrowserAlice");
    const targetRow = admin.page.getByRole("row").filter({
      has: admin.page.getByRole("link", {
        name: "BrowserAlice",
        exact: true,
      }),
    });
    await targetRow
      .getByRole("button", { name: "Ban user", exact: true })
      .click();
    const ban = admin.page.getByRole("dialog", { name: /Ban BrowserAlice/ });
    await ban.getByRole("textbox").fill("Synthetic moderation action.");
    await ban.getByRole("button", { name: "Ban user", exact: true }).click();
    await expect(ban).toHaveCount(0);
    await expect(admin.page.getByText("Banned", { exact: true })).toBeVisible();
    await admin.page
      .getByRole("button", { name: "Unban user", exact: true })
      .click();
    const unban = admin.page.getByRole("dialog", {
      name: /Unban BrowserAlice/,
    });
    await unban.getByRole("textbox").fill("Synthetic appeal accepted.");
    await unban
      .getByRole("button", { name: "Unban user", exact: true })
      .click();
    await expect(unban).toHaveCount(0);
    await admin.page
      .getByRole("button", { name: "Action log", exact: true })
      .click();
    await expect(
      admin.page.getByText("Synthetic appeal accepted.", { exact: true }),
    ).toBeVisible();
    await admin.page.screenshot({ path: info.outputPath("admin.png") });
  } finally {
    await Promise.allSettled(contexts.map((context) => context.close()));
  }
});

test("shows tournament ranking controls and seeds demo data only for local administrators", async ({
  browser,
}) => {
  const { account, context, page } = await createUser(
    browser,
    "BrowserRankingsAdmin",
  );
  try {
    const seedButton = page.getByRole("button", { name: "Fill demo data" });
    const tournamentTab = page.getByRole("button", {
      name: "Tournament ranking",
      exact: true,
    });
    const tournament = page.getByRole("combobox", {
      name: "Tournament",
      exact: true,
    });
    await page.goto("/rankings");
    await tournamentTab.click();
    await expect(tournament).toHaveValue("winter-cup");
    const standings = page.getByRole("table");
    await expect(
      standings.getByRole("link", { name: /Nova Strike/ }),
    ).toBeVisible();
    await tournament.selectOption("sunday-micro");
    await expect(
      standings.getByRole("link", { name: /Nova Strike/ }),
    ).toHaveCount(0);
    await expect(
      standings.getByRole("link", { name: /Polar Echo/ }),
    ).toBeVisible();
    await expect(seedButton).toHaveCount(0);

    sql(`UPDATE users SET is_admin = 1 WHERE id = '${account.id}';`);
    await page.reload();
    await tournamentTab.click();
    await tournament.selectOption("winter-cup");
    await expect(
      standings.getByRole("link", { name: /Nova Strike/ }),
    ).toBeVisible();
    const [seedResponse] = await Promise.all([
      page.waitForResponse(
        (response) =>
          response.url() === `${origin}/api/admin/demo-seed` &&
          response.request().method() === "POST",
      ),
      seedButton.click(),
    ]);
    expect(seedResponse.ok()).toBe(true);
    await expect(page.getByRole("status")).toHaveText("Demo data ready.");

    await page.route("**/api/auth/me", async (route) => {
      const response = await route.fetch();
      await route.fulfill({
        response,
        json: { ...((await response.json()) as AuthResponse), localDev: false },
      });
    });
    await page.reload();
    await expect(
      page.getByText("Demo standings", { exact: true }),
    ).toBeVisible();
    await expect(seedButton).toHaveCount(0);
  } finally {
    await context.close();
  }
});
test("connects through FACEIT and shows cached public details until the owner unlinks", async ({
  browser,
}) => {
  const { page, context, account } = await createUser(browser, "BrowserFaceit");
  const guest = await browser.newContext({
    locale: "pl-PL",
    viewport: { width: 320, height: 800 },
  });
  const profile = await guest.newPage();
  const panel = page.getByRole("region", { name: "FACEIT" });
  const publicPanel = profile.getByRole("region", { name: "FACEIT" });
  let available = false;
  try {
    await page.route("**/api/auth/me", async (route) => {
      const response = await route.fetch();
      const session = (await response.json()) as AuthResponse;
      if (session.account) session.account.faceitLinkAvailable = available;
      await route.fulfill({ response, json: session });
    });
    await page.goto("/account");
    const connect = panel.getByRole("button", { name: "Connect FACEIT" });
    await expect(connect).toBeDisabled();
    await expect(panel).toContainText("Unknown");
    available = true;
    await page.reload();
    await page.route("**/api/account/faceit/link", (route) =>
      route.fulfill({
        json: {
          authorizationUrl: "https://accounts.faceit.com/?state=synthetic",
        },
      }),
    );
    await page.route("https://accounts.faceit.com/**", (route) =>
      route.fulfill({
        status: 302,
        headers: { location: origin + "/account?faceit=cancelled" },
      }),
    );
    await connect.click();
    await expect(panel.getByRole("status")).toContainText("cancelled");
    const retry = new Date(Date.now() + 3600000).toISOString();
    const old = new Date(Date.now() - 25 * 3600000).toISOString();
    const linkId = crypto.randomUUID();
    sql(
      "INSERT INTO faceit_links(id,user_id,player_id,nickname,level,checked_at,retry_after) VALUES('" +
        linkId +
        "','" +
        account.id +
        "','" +
        crypto.randomUUID() +
        "','BrowserFixture',8,'" +
        old +
        "','" +
        retry +
        "')",
    );
    await profile.goto(origin + "/players/" + account.id);
    await expect(publicPanel).toContainText("Połączono przez FACEIT");
    await expect(publicPanel).toContainText("Poziom FACEIT");
    await expect(publicPanel.getByText("8", { exact: true })).toBeVisible();
    await expect(
      publicPanel.getByText("BrowserFixture", { exact: true }),
    ).toBeVisible();
    await expect(
      publicPanel.getByRole("link", { name: "BrowserFixture" }),
    ).toHaveCount(0);
    await expect(publicPanel).toContainText("nieaktualne");
    await expectNoHorizontalOverflow(profile, publicPanel);
    await page.reload();
    await expect(panel).toContainText("out of date");
    await page.route("**/api/account/faceit/refresh", (route) =>
      route.fulfill({
        json: {
          faceit: {
            linkId,
            nickname: "BrowserFixture",
            level: 9,
            checkedAt: new Date().toISOString(),
            status: "current",
          },
        },
      }),
    );
    await panel.getByRole("button", { name: "Refresh" }).click();
    await expect(panel.getByText("9", { exact: true })).toBeVisible();
    await panel.getByRole("button", { name: "Unlink FACEIT" }).click();
    const dialog = page.getByRole("dialog", { name: "Unlink FACEIT" });
    const input = dialog.getByLabel("Current CGP password");
    await expect(input).toBeFocused();
    await expect(dialog).toContainText("seven days");
    await input.fill("wrong password");
    await dialog.getByRole("button", { name: "Unlink FACEIT" }).click();
    await expect(dialog.getByRole("alert")).toBeVisible();
    sql(
      `UPDATE faceit_links SET unlinked_at = CURRENT_TIMESTAMP WHERE id = '${linkId}';
       INSERT INTO faceit_links(id,user_id,player_id,nickname,level,checked_at)
       VALUES('${crypto.randomUUID()}','${account.id}','${crypto.randomUUID()}','NewBrowserFixture',6,'${new Date().toISOString()}')`,
    );
    await input.fill(password);
    await dialog.getByRole("button", { name: "Unlink FACEIT" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(panel.getByRole("alert")).toContainText(
      "Your FACEIT connection changed",
    );
    await expect(
      panel.getByText("NewBrowserFixture", { exact: true }),
    ).toBeVisible();
    await panel.getByRole("button", { name: "Unlink FACEIT" }).click();
    await expect(input).toHaveValue("");
    await input.fill(password);
    await dialog.getByRole("button", { name: "Unlink FACEIT" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(panel).toContainText("Unknown");
    await profile.reload();
    await expect(publicPanel).toContainText("Nieznany");
    await expect(publicPanel.getByText("BrowserFixture")).toHaveCount(0);
  } finally {
    await Promise.all([context.close(), guest.close()]);
  }
});

test("keeps a team icon through signup and reviews the resubmitted snapshot", async ({
  page,
  browser,
}) => {
  const name = "Icon Review Team";
  const source = "https://example.test/team-icon.svg";
  const moderator = await createUser(browser, "IconModerator");
  const pixel = (icon: Locator) =>
    icon.evaluate((element) => {
      const canvas = element as HTMLCanvasElement;
      return Array.from(canvas.getContext("2d")!.getImageData(0, 0, 1, 1).data);
    });
  let sourceReads = 0;
  try {
    await page.route(source, async (route) => {
      sourceReads++;
      await route.fulfill({
        contentType: "image/svg+xml",
        headers: { "Access-Control-Allow-Origin": "*" },
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><rect width="32" height="32" fill="#ff0000"/></svg>',
      });
    });
    let moderatorReads = 0;
    await moderator.page.route(source, async (route) => {
      moderatorReads++;
      await route.abort();
    });
    await page.goto("/teams");
    await page
      .locator(".section-toolbar")
      .getByRole("button", { name: "Create team" })
      .click();
    const create = page.getByRole("dialog", { name: "Create team" });
    await create.getByLabel(/^Team name/).fill(name);
    await create.getByLabel(/^Tag/).fill("SNAP");
    await create.getByLabel(/^Team icon URL/).fill(source);
    await create.getByRole("button", { name: "Create team" }).click();
    await expect(page).toHaveURL(/\/register\?/);
    await page.getByLabel(/^Username/).fill("IconCaptain");
    await page.getByLabel(/^Email/).fill("iconcaptain@example.com");
    await page
      .locator('input[autocomplete="new-password"]')
      .first()
      .fill(password);
    await page
      .locator('input[autocomplete="new-password"]')
      .last()
      .fill(password);
    await page
      .locator("form")
      .getByRole("button", { name: "Create account" })
      .click();
    await expect(create).toBeVisible();
    await expect
      .poll(() => pixel(create.locator("canvas")))
      .toEqual([255, 0, 0, 255]);
    await create.getByRole("button", { name: "Create team" }).click();
    await expect(page).toHaveURL(/\/teams\/[a-f0-9-]+$/);
    const teamPath = new URL(page.url()).pathname;

    sql(`UPDATE users SET is_admin = 1 WHERE id = '${moderator.account.id}'`);
    await moderator.page.goto("/admin");
    await moderator.page
      .getByRole("button", { name: "Teams", exact: true })
      .click();
    const card = moderator.page.locator("article").filter({ hasText: name });
    await expect(card.getByText("SNAP", { exact: true })).toBeVisible();
    await expect
      .poll(() => pixel(card.locator("canvas")))
      .toEqual([255, 0, 0, 255]);
    await card.getByRole("button", { name: "Reject" }).click();
    await expect(card).toHaveCount(0);

    await page.goto("/teams");
    await page.getByLabel("Search teams by name or tag").fill(name);
    const directoryEntry = page.getByRole("link", {
      name: new RegExp(name + " · Rejected"),
    });
    await expect(directoryEntry).toHaveAccessibleName(/SNAP/);
    await expect(
      directoryEntry.getByText("SNAP", { exact: true }),
    ).toBeVisible();
    await directoryEntry.click();
    await expect(page).toHaveURL(origin + teamPath);
    await expect(
      page.locator(".team-header").getByText("SNAP", { exact: true }),
    ).toBeVisible();
    await expect
      .poll(() => page.locator(".team-header").ariaSnapshot())
      .toContain("SNAP");
    await page.getByRole("button", { name: "Edit and resubmit" }).click();
    const edit = page.getByRole("dialog", { name: "Edit and resubmit" });
    await expect(edit.getByLabel(/^Tag/)).toHaveValue("SNAP");
    const revisedName = name + " Revised";
    await edit.getByLabel(/^Team name/).fill(revisedName);
    await edit.getByLabel(/^Tag/).fill("SNAP2");
    const replacement = await page.evaluate(() => {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 32;
      const ctx = canvas.getContext("2d")!;
      ctx.fillStyle = "#00ff00";
      ctx.fillRect(0, 0, 32, 32);
      return canvas.toDataURL("image/png").split(",")[1];
    });
    await edit.getByLabel(/^Team icon file/).setInputFiles({
      name: "team.png",
      mimeType: "image/png",
      buffer: Buffer.from(replacement, "base64"),
    });
    await edit.getByRole("button", { name: "Edit and resubmit" }).click();
    await expect(
      page.getByText("Pending approval", { exact: true }),
    ).toBeVisible();
    await moderator.page.reload();
    await moderator.page
      .getByRole("button", { name: "Teams", exact: true })
      .click();
    await expect
      .poll(() => pixel(card.locator("canvas")))
      .toEqual([0, 255, 0, 255]);
    await card.getByRole("button", { name: "Approve" }).click();
    await expect(card).toHaveCount(0);
    await moderator.page.getByRole("button", { name: "Action log" }).click();
    const history = moderator.page.getByRole("row").filter({
      has: moderator.page.getByRole("link", { name: new RegExp(name) }),
    });
    await expect(history).toHaveCount(2);
    await expect(history.nth(0)).toContainText("Team approved");
    await expect(history.nth(0)).toContainText(revisedName);
    await expect(history.nth(0)).toContainText("SNAP2");
    await expect(history.nth(1)).toContainText("Team rejected");
    await expect(history.nth(1)).toContainText(name);
    await expect(history.nth(1)).not.toContainText(revisedName);
    await expect(history.nth(1)).toContainText(/\bSNAP\b/);
    for (const row of await history.all()) {
      await expect(row).toContainText("IconModerator");
      await expect(row.getByRole("link")).toHaveAttribute("href", teamPath);
    }
    await moderator.page.goto(teamPath);
    await expect
      .poll(() => pixel(moderator.page.locator("canvas.team-icon")))
      .toEqual([0, 255, 0, 255]);
    expect(moderatorReads).toBe(0);
    expect(sourceReads).toBe(1);
  } finally {
    await moderator.context.close();
  }
});

test("dismisses a team form while its icon is processing without saving or navigating", async ({
  page: guest,
  browser,
}) => {
  const captain = await createUser(browser, "DismissCaptain");
  try {
    for (const page of [guest, captain.page]) {
      await page.goto("/teams");
      let writes = 0;
      page.on("request", (request) => {
        if (
          request.method() === "POST" &&
          new URL(request.url()).pathname === "/api/teams"
        )
          writes++;
      });
      const source = "https://example.test/slow-team-icon.png";
      await page.route(source, (route) =>
        route.fulfill({
          path: "public/brand/favicon.png",
          contentType: "image/png",
          headers: { "Access-Control-Allow-Origin": "*" },
        }),
      );
      await page.evaluate((source) => {
        const decode = HTMLImageElement.prototype.decode;
        HTMLImageElement.prototype.decode = async function () {
          await decode.call(this);
          if (this.src !== source) return;
          document.documentElement.dataset.iconDecoded = "true";
          await new Promise<void>((resolve) =>
            window.addEventListener("release-test-icon", () => resolve(), {
              once: true,
            }),
          );
        };
      }, source);
      const open = page
        .locator(".section-toolbar")
        .getByRole("button", { name: "Create team" });
      await open.click();
      const dialog = page.getByRole("dialog", { name: "Create team" });
      await dialog.getByLabel(/^Team name/).fill("Dismissed Roster");
      await dialog.getByLabel(/^Tag/).fill("DSMS");
      await dialog.getByLabel(/^Team icon URL/).fill(source);
      await dialog.getByRole("button", { name: "Create team" }).click();
      await expect(page.locator("html")).toHaveAttribute(
        "data-icon-decoded",
        "true",
      );
      if (page === guest) await page.keyboard.press("Escape");
      else
        await dialog
          .getByRole("button", { name: "Close", exact: true })
          .click();
      await expect(dialog).toHaveCount(0);
      await page.evaluate(async () => {
        window.dispatchEvent(new Event("release-test-icon"));
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
      });
      await expect(page).toHaveURL(/\/teams$/);
      await open.click();
      await expect(dialog.getByLabel(/^Team name/)).toHaveValue("");
      expect(writes).toBe(0);
    }
  } finally {
    await captain.context.close();
  }
});
