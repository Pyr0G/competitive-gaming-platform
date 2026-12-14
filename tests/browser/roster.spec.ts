import { expect, test, type Page } from "@playwright/test";
import { registerUsingApi } from "./account-mail";
import { sql } from "./database";

const password = "Synthetic roster passphrase!";
const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });

async function createTeam(page: Page, origin: string, suffix: string) {
  const signup = await registerUsingApi(
    page.request,
    origin,
    `RosterCaptain${suffix}`,
    password,
  );
  expect(signup.status()).toBe(201);
  const { account, csrfToken } = await signup.json();
  const response = await page.request.post("/api/teams", {
    headers: { Origin: origin, "X-CSRF-Token": csrfToken },
    data: { name: `Roster Club ${suffix}`, tag: `RC${suffix}`, game: "cs2" },
  });
  expect(response.status()).toBe(201);
  const { team } = await response.json();
  sql(`UPDATE teams SET status = 'approved' WHERE id = '${team.id}'`);
  return { path: `/teams/${team.id}`, account };
}

test.beforeEach(() => {
  sql("DELETE FROM rate_limits; DELETE FROM activation_mail_budget;");
});

test("manages recruitment and a single-use invitation, joins after sign-in and preserves a disbanded team page", async ({
  page,
  browser,
  baseURL,
}) => {
  const origin = new URL(baseURL!).origin;
  const { path } = await createTeam(page, origin, "One");
  const guest = await browser.newContext({ baseURL });
  try {
    const signup = await registerUsingApi(
      guest.request,
      origin,
      "RosterMember",
      password,
    );
    expect(signup.status()).toBe(201);
    await guest.clearCookies();
    const member = await guest.newPage();
    await member.goto(path);
    await expect(
      member.getByRole("link", { name: /RosterCaptainOne/ }),
    ).toBeVisible();
    await expect(button(member, "Team settings")).toHaveCount(0);
    await expect(button(member, "Invite a player")).toHaveCount(0);

    await page.goto(path);
    await button(page, "Open recruitment").click();
    await expect(button(page, "Close recruitment")).toBeVisible();
    await page.goto("/teams");
    await button(page, "Recruiting").click();
    const teamLink = page.locator(`.entity-list a[href="${path}"]`);
    await expect(teamLink).toContainText("Starters 4");
    await teamLink.click();
    await button(page, "Invite a player").click();
    await button(page, "Create invitation").click();
    const link = page.getByLabel("Invitation link", { exact: true });
    await expect(link).toHaveValue(/\/teams#invite=/);
    const old = await link.inputValue();
    await button(page, "Replace invitation").click();
    await expect(link).not.toHaveValue(old);
    const current = await link.inputValue();
    await page.keyboard.press("Escape");

    await member.goto(current);
    const dialog = member.getByRole("dialog", { name: "Join a team" });
    const input = dialog.getByLabel("Invitation code or link");
    await expect(input).toHaveValue(current.split("#invite=")[1]);
    await dialog.getByRole("button", { name: "Sign in" }).click();
    await expect(member).toHaveURL("/login?next=/teams");
    await member.getByLabel("Username or email").fill("RosterMember");
    await member.getByLabel("Password", { exact: true }).fill(password);
    await button(member, "Sign in").click();
    await expect(input).toHaveValue(current.split("#invite=")[1]);
    await input.fill(old);
    await button(member, "Check invitation").click();
    await expect(dialog.getByRole("alert")).toContainText(
      "replaced or revoked",
    );
    await input.fill(current);
    await button(member, "Check invitation").click();
    await expect(
      dialog.getByText("Roster Club One", { exact: true }),
    ).toBeVisible();
    await button(member, "Confirm and join").click();
    await expect(member).toHaveURL(path);
    await expect(button(member, "Leave team")).toBeVisible();
    await expect(button(member, "Invite a player")).toHaveCount(0);

    await page.reload();
    await button(page, "Manage RosterMember").click();
    await button(page, "Move to substitutes").click();
    const bench = page
      .locator(".roster-group")
      .filter({ hasText: "Substitutes" });
    await expect(
      bench.getByRole("link", { name: /RosterMember/ }),
    ).toBeVisible();
    await button(page, "Manage RosterMember").click();
    await page
      .getByLabel("Swap places with")
      .selectOption({ label: "RosterCaptainOne" });
    await button(page, "Move to starters").click();
    await expect(
      bench.getByRole("link", { name: /RosterCaptainOne/ }),
    ).toBeVisible();

    await button(member, "Leave team").click();
    await member
      .getByRole("dialog")
      .getByRole("button", { name: "Leave team" })
      .click();
    await expect(member).toHaveURL("/teams");
    await page.reload();
    await button(page, "Disband team").click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Disband team" })
      .click();
    await expect(page).toHaveURL("/teams");
    await guest.clearCookies();
    await member.goto(path);
    await expect(
      member.getByRole("heading", { name: "Roster Club One" }),
    ).toBeVisible();
    await expect(member.locator(".team-hero-copy")).toContainText("Disbanded");
    await expect(member.locator(".roster-player")).toHaveCount(0);
  } finally {
    await guest.close();
  }
});

test("supports Polish captain actions on narrow screens and submits settings for review", async ({
  page,
  baseURL,
}, info) => {
  const { path, account } = await createTeam(
    page,
    new URL(baseURL!).origin,
    "PL",
  );
  sql(
    `UPDATE users SET language = 'pl', locale = 'pl-PL', time_zone = 'Europe/Warsaw' WHERE id = '${account.id}'`,
  );
  await page.setViewportSize({ width: 350, height: 800 });
  await page.goto(path);
  await button(page, "Zaproś gracza").press("Enter");
  await button(page, "Utwórz zaproszenie").press("Enter");
  const dialog = page.getByRole("dialog");
  await expect(
    dialog.getByLabel("Link zaproszenia", { exact: true }),
  ).toHaveValue(/#invite=/);
  await expect
    .poll(() =>
      dialog.evaluate((element) => element.scrollWidth <= element.clientWidth),
    )
    .toBe(true);
  await button(page, "Cofnij zaproszenie").click();
  await expect(button(page, "Zaproś gracza")).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    )
    .toBe(true);
  await page.screenshot({
    path: info.outputPath("roster-mobile-pl.png"),
    fullPage: true,
    animations: "disabled",
  });
  await button(page, "Ustawienia drużyny").press("Enter");
  await dialog.getByLabel(/^Nazwa drużyny/).fill("Roster Club New");
  await button(page, "Wyślij do zatwierdzenia").click();
  await expect(
    page.getByRole("heading", { name: "Roster Club New" }),
  ).toBeVisible();
  await expect(button(page, "Zaproś gracza")).toHaveCount(0);
});
