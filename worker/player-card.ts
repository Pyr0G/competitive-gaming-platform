import { Hono } from "hono";
import { z } from "zod";
import type { PlayerTeamsResponse } from "../shared/contracts";
import { fail, requireAuth, throttle, type AppEnv } from "./core";
import { canViewTeamSql } from "./teams";

interface PlayerTeamRow {
  id: string;
  name: string;
  tag: string;
  game: PlayerTeamsResponse["teams"][number]["game"];
  icon_pixels: string | null;
  role: "captain" | "member";
  joined_at: string;
}

export const playerCardRouter = new Hono<AppEnv>();

playerCardRouter.get("/players/:id/teams", requireAuth, async (c) => {
  const parsed = z.uuid().safeParse(c.req.param("id"));
  if (!parsed.success) fail(404, "NOT_FOUND");
  const viewer = c.get("account");
  await throttle(c, `player-teams:${viewer.id}`, 120, 60);
  const result = await c.env.DB.prepare(
    `SELECT teams.id, teams.name, teams.tag, teams.game, teams.icon_pixels,
       team_members.role, team_members.joined_at
     FROM team_members
     JOIN users ON users.id = team_members.user_id AND users.banned_at IS NULL AND users.deleted_at IS NULL
     JOIN teams ON teams.id = team_members.team_id
     LEFT JOIN team_moderation ON team_moderation.team_id = teams.id
     WHERE team_members.user_id = ? AND ${canViewTeamSql}
     ORDER BY team_members.role = 'captain' DESC, team_members.joined_at DESC
     LIMIT 5`,
  )
    .bind(parsed.data, viewer.id, viewer.isAdmin ? 1 : 0)
    .all<PlayerTeamRow>();
  const response: PlayerTeamsResponse = {
    teams: result.results.map((row) => ({
      id: row.id,
      name: row.name,
      tag: row.tag,
      game: row.game,
      iconPixels: row.icon_pixels,
      role: row.role,
      joinedAt: row.joined_at,
    })),
  };
  return c.json(response);
});
