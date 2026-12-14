import { expect, test } from "@playwright/test";
import { sql } from "./database";

test("shows all public memberships and preserves tournament history when the lineup becomes a past team", async ({
  page,
}, info) => {
  const squads = ["Silver Orbit", "Ember Coast", "Dawn Academy"].map(
    (name, index) => ({
      id: crypto.randomUUID(),
      name,
      tag: ["SOR", "ECO", "DAC"][index],
      players: Array.from({ length: 5 }, () => crypto.randomUUID()),
    }),
  );
  const [first, other, current] = squads;
  const player = first.players[1];
  const event = crypto.randomUUID();
  const statements = squads.flatMap(({ id, name, tag, players }, index) => [
    ...players.map(
      (user, i) =>
        `INSERT INTO users(id,username,username_key,email,email_key,password_hash) VALUES ('${user}','${tag}${i}','${tag.toLowerCase()}${i}','${user}@example.com','${user}@example.com','synthetic')`,
    ),
    `INSERT INTO teams(id,name,name_key,tag,tag_key,captain_id,status,game) VALUES ('${id}','${name}',lower('${name}'),'${tag}',lower('${tag}'),'${players[0]}','approved','${index === 2 ? "valorant" : "cs2"}')`,
    ...players.map(
      (user, i) =>
        `INSERT INTO team_members(team_id,user_id,role) VALUES ('${id}','${user}','${i === 0 ? "captain" : "member"}')`,
    ),
  ]);
  sql(
    [
      "DELETE FROM rate_limits",
      ...statements,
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
