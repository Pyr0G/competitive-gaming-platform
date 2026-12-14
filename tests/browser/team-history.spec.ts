import { expect, test } from "@playwright/test";
import { registerUsingApi } from "./account-mail";
import { sql } from "./database";

function squad(name: string, tag: string, game = "cs2") {
  const id = crypto.randomUUID();
  const players = Array.from({ length: 5 }, () => crypto.randomUUID());
  const statements = [
    ...players.map(
      (user, i) =>
        `INSERT INTO users(id,username,username_key,email,email_key,password_hash) VALUES ('${user}','${tag}${i}','${tag.toLowerCase()}${i}','${user}@example.com','${user}@example.com','synthetic')`,
    ),
    `INSERT INTO teams(id,name,name_key,tag,tag_key,captain_id,status,game) VALUES ('${id}','${name}',lower('${name}'),'${tag}',lower('${tag}'),'${players[0]}','approved','${game}')`,
    ...players.map(
      (user, i) =>
        `INSERT INTO team_members(team_id,user_id,role) VALUES ('${id}','${user}','${i === 0 ? "captain" : "member"}')`,
    ),
  ];
  return { id, name, players, statements };
}

test("shows all public memberships and preserves tournament history when the lineup becomes a past team", async ({
  page,
}, info) => {
  const first = squad("Silver Orbit", "SOR");
  const other = squad("Ember Coast", "ECO");
  const current = squad("Dawn Academy", "DAC", "valorant");
  const player = first.players[1];
  const event = crypto.randomUUID();
  sql(
    [
      "DELETE FROM rate_limits",
      ...first.statements,
      ...other.statements,
      ...current.statements,
      `INSERT INTO team_members(team_id,user_id,role,position) VALUES ('${current.id}','${player}','member','substitute')`,
      `INSERT INTO lineup_events(id,name,game,capacity) VALUES ('${event}','Winter Invitational','cs2',2)`,
      `INSERT INTO lineup_entries(event_id,team_id) VALUES ('${event}','${first.id}'),('${event}','${other.id}')`,
    ].join("; "),
  );
  await page.addInitScript(() =>
    localStorage.setItem("cgp.demo.enabled", "false"),
  );
  await page.goto(`/teams/${first.id}`);
  await expect(page.locator(".roster-lock")).toBeVisible();
  await expect(page.locator(".lineup-history")).toContainText(
    "Winter Invitational",
  );
  await page.goto(`/players/${player}`);
  const card = page.locator(".player-card-identity");
  await expect(card.locator(".player-card-team")).toHaveCount(2);
  await expect(card.getByRole("link", { name: /Dawn Academy/ })).toContainText(
    "Substitute",
  );
  sql(`INSERT INTO lineup_results(id,event_id,team_id,opponent_id,best_of,score,opponent_score,source) VALUES ('${crypto.randomUUID()}','${event}','${first.id}','${other.id}',3,2,1,'Synthetic source');
    UPDATE lineup_events SET status='completed' WHERE id='${event}';
    DELETE FROM teams WHERE id='${first.id}'`);
  await page.reload();
  await expect(card.locator(".player-card-team")).toHaveCount(1);
  const history = page.locator(".lineup-history");
  await expect(history).toContainText("2 – 1");
  await expect(history).toContainText("Ember Coast");
  await history.getByText("Registered lineup").press("Enter");
  await expect(history.getByRole("link", { name: "SOR1" })).toHaveAttribute(
    "href",
    `/players/${player}`,
  );
  await page.screenshot({
    path: info.outputPath("player-history.png"),
    animations: "disabled",
    fullPage: true,
  });
  await history.getByRole("link", { name: "Silver Orbit" }).click();
  await expect(page.locator(".team-header")).toContainText("Disbanded");
  await expect(history).toContainText("Confirmed result");
  await page.setViewportSize({ width: 320, height: 760 });
  await expect
    .poll(() =>
      page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    )
    .toBe(true);
});

test("refreshes loaded tournament history when a moderator corrects the team name in place", async ({
  page,
  baseURL,
}) => {
  sql("DELETE FROM rate_limits; DELETE FROM activation_mail_budget;");
  const signup = await registerUsingApi(
    page.request,
    new URL(baseURL!).origin,
    "HistoryModerator",
    "Synthetic history moderator password 42!",
  );
  expect(signup.status()).toBe(201);
  const { account } = await signup.json();
  const team = squad("Northern Light", "NLT");
  const event = crypto.randomUUID();
  sql(
    [
      `UPDATE users SET is_admin = 1 WHERE id = '${account.id}'`,
      ...team.statements,
      `INSERT INTO lineup_events(id,name,game,capacity) VALUES ('${event}','Autumn Invitational','cs2',2)`,
      `INSERT INTO lineup_entries(event_id,team_id) VALUES ('${event}','${team.id}')`,
      `UPDATE lineup_events SET status = 'completed' WHERE id = '${event}'`,
    ].join("; "),
  );
  await page.goto(`/teams/${team.id}`);
  const history = page.locator(".lineup-history");
  const link = history.getByRole("link", { name: team.name, exact: true });
  await expect(link).toBeVisible();
  await page.getByRole("button", { name: "Edit team", exact: true }).click();
  const dialog = page.getByRole("dialog");
  const corrected = "Northern Lights";
  await dialog.getByLabel("Team name").fill(corrected);
  await dialog.getByLabel(/^Reason/).fill("Correct the team name.");
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("heading", { name: corrected })).toBeVisible();
  await expect(history.getByRole("link", { name: corrected })).toBeVisible();
  await expect(link).toHaveCount(0);
});
