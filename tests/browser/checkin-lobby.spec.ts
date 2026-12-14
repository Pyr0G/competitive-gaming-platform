import { expect, test, type Page } from "@playwright/test";
import { registerUsingApi } from "./account-mail";
import { sql } from "./database";

async function captain(page: Page, origin: string, tag: string) {
  const signup = await registerUsingApi(
    page.request,
    origin,
    `Captain${tag}`,
    "Synthetic tournament captain passphrase!",
  );
  expect(signup.status()).toBe(201);
  const { account } = await signup.json();
  const id = crypto.randomUUID();
  const statements = [
    `INSERT INTO teams(id,name,name_key,tag,tag_key,captain_id,status,game)
     VALUES ('${id}','Squad ${tag}',lower('Squad ${tag}'),'${tag}',lower('${tag}'),'${account.id}','approved','cs2')`,
    `INSERT INTO team_members(team_id,user_id,role) VALUES ('${id}','${account.id}','captain')`,
  ];
  for (let i = 1; i < 5; i++) {
    const user = crypto.randomUUID();
    statements.push(
      `INSERT INTO users(id,username,username_key,email,email_key,password_hash)
       VALUES ('${user}','${tag}${i}', lower('${tag}${i}'),'${user}@example.com','${user}@example.com','synthetic')`,
      `INSERT INTO team_members(team_id,user_id,role) VALUES ('${id}','${user}','member')`,
    );
  }
  await page.addInitScript(() =>
    localStorage.setItem("cgp.demo.enabled", "false"),
  );
  return { id, statements, captain: account.id };
}

test("organizes a round robin, checks in teams and resolves a private dispute with demo mode off", async ({
  page,
  browser,
  baseURL,
}) => {
  const origin = new URL(baseURL!).origin;
  const other = await browser.newContext({
    baseURL,
    viewport: { width: 320, height: 800 },
  });
  try {
    sql("DELETE FROM rate_limits; DELETE FROM activation_mail_budget;");
    const opponent = await other.newPage();
    const first = await captain(page, origin, "CGA");
    const second = await captain(opponent, origin, "CGB");
    sql(
      [
        ...first.statements,
        ...second.statements,
        `UPDATE users SET is_admin = 1 WHERE id = '${first.captain}'`,
        `UPDATE users SET language = 'pl', locale = 'pl-PL', time_zone = 'Europe/Warsaw' WHERE id = '${second.captain}'`,
      ].join("; "),
    );

    const name = "summer-group-stage";
    await page.goto("/tournaments");
    await page.getByLabel(/^Tournament ID/).fill(name);
    await page
      .getByRole("button", { name: "Set up tournament" })
      .press("Enter");
    await page
      .getByRole("combobox", { name: "Format", exact: true })
      .selectOption("round_robin");
    await page
      .getByRole("button", { name: "Start 30-minute check-in now" })
      .click();
    await page.getByRole("button", { name: "Register team" }).click();
    await page.getByRole("button", { name: "Check in", exact: true }).click();
    await expect(page.locator(".checkin-row.is-own")).toContainText(
      "Checked in",
    );

    await opponent.goto("/tournaments");
    await opponent.getByRole("link", { name }).click();
    await opponent
      .getByRole("button", { name: "Zapisz drużynę" })
      .press("Enter");
    await opponent
      .getByRole("button", { name: "Potwierdź obecność" })
      .press("Enter");
    await expect(opponent.locator(".checkin-row.is-own")).toContainText(
      "Potwierdzona",
    );
    await expect
      .poll(() =>
        opponent.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      )
      .toBe(true);

    await page.reload();
    await page.getByText("Organizer controls").click();
    await expect(
      page.getByRole("button", { name: "Schedule check-in" }),
    ).toHaveCount(0);
    await page.getByRole("button", { name: "Close check-in now" }).click();
    await page.getByRole("link", { name: "Open match lobby" }).click();
    await expect(page.locator(".lobby-admin")).toContainText("Round robin");
    await page
      .getByRole("combobox", { name: "Team A", exact: true })
      .selectOption(first.id);
    await page
      .getByRole("combobox", { name: "Team B", exact: true })
      .selectOption(second.id);
    await page
      .getByLabel("FACEIT match ID (optional)")
      .fill("example-match-01");
    await page.getByRole("button", { name: "Save lobby" }).click();
    await expect(page.locator(".lobby-status")).toHaveText("Awaiting results");
    await expect(page.locator(".scoreboard")).toHaveCount(0);

    await opponent.reload();
    await opponent.getByRole("link", { name: `${name}~r1~m1` }).click();
    await expect(opponent.locator(".lobby-status")).toHaveText(
      "Czeka na wyniki",
    );
    await expect
      .poll(() =>
        opponent.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      )
      .toBe(true);
    await opponent.getByText("Zgłoś problem").press("Enter");
    await opponent
      .getByLabel("Co się stało?")
      .fill("Synthetic score disagreement");
    await opponent.getByRole("button", { name: "Otwórz spór" }).click();
    await expect(opponent.locator(".lobby-status")).toHaveText("Sporny");

    await page.goto("/admin");
    await page.getByRole("button", { name: "Match disputes" }).click();
    const card = page
      .locator(".dispute-card")
      .filter({ hasText: "Synthetic score disagreement" });
    const scores = card.getByRole("spinbutton");
    await expect(scores.nth(0)).toHaveValue("");
    await expect(scores.nth(1)).toHaveValue("");
    await scores.nth(0).fill("2");
    await scores.nth(1).fill("1");
    await card.getByLabel("Decision note").fill("Synthetic review note");
    await card.getByRole("button", { name: "Resolve and verify" }).click();
    await expect(
      page.getByText("Dispute resolved and result verified."),
    ).toBeVisible();
    await page.goto(`/tournaments/${name}`);
    await expect(
      page.locator(
        '.checkin-panel a[href^="/matches/"]:not(.checkin-register a)',
      ),
    ).toHaveCount(1);
    await page.getByText("Organizer controls").click();
    await page.getByRole("button", { name: "Complete tournament" }).click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Complete tournament" })
      .click();
    await expect(page.locator(".checkin-panel")).toContainText(
      "Tournament completed.",
    );

    await other.clearCookies();
    await opponent.reload();
    await expect(opponent.locator(".lobby-status")).toHaveText("Zweryfikowany");
    await expect(opponent.locator(".lobby-score")).toContainText("2:1");
    await expect(
      opponent.locator(
        ".lobby-dispute, .lobby-reports, .lobby-faceit, .lobby-report-form, .lobby-admin",
      ),
    ).toHaveCount(0);
    await expect(opponent.locator(".lobby-verified a")).toHaveCount(0);
  } finally {
    await other.close();
  }
});
