import { Hono } from "hono";
import { z } from "zod";
import type { PlayerTeamsResponse } from "../shared/contracts";
import {
  activeSessionSql,
  decodeCursor,
  encodeCursor,
  fail,
  requestKey,
  throttle,
  type AppEnv,
} from "./core";
import { publishedTeamSql } from "./teams";

interface PlayerTeamRow {
  id: string;
  name: string;
  tag: string;
  game: PlayerTeamsResponse["teams"][number]["game"];
  icon_pixels: string | null;
  role: "captain" | "member";
  joined_at: string;
  position: PlayerTeamsResponse["teams"][number]["position"];
  visible: number;
}

const cursorSchema = z
  .object({
    role: z.enum(["captain", "member"]),
    joinedAt: z.string().max(40),
    id: z.uuid(),
  })
  .strict();

export const playerCardRouter = new Hono<AppEnv>();

playerCardRouter.get("/players/:id/teams", async (c) => {
  const parsed = z.uuid().safeParse(c.req.param("id"));
  if (!parsed.success) fail(404, "NOT_FOUND");
  const viewer = c.get("account");
  await throttle(c, `player-teams:${viewer?.id ?? requestKey(c)}`, 120, 60);
  const cursor = decodeCursor(c.req.query("cursor"), cursorSchema);
  const result = await c.env.DB.prepare(
    `WITH reader AS (SELECT users.id, users.is_admin ${activeSessionSql}), memberships AS (
     SELECT teams.id, teams.name, teams.tag, teams.game, teams.icon_pixels,
       team_members.role, team_members.joined_at, team_members.position,
       (${publishedTeamSql} OR EXISTS (SELECT 1 FROM reader WHERE id = teams.captain_id OR is_admin = 1)) AS visible
     FROM team_members
     JOIN unbanned_users AS users ON users.id = team_members.user_id
     JOIN teams ON teams.id = team_members.team_id
     LEFT JOIN current_team_moderation AS team_moderation ON team_moderation.team_id = teams.id
     WHERE team_members.user_id = ?)
     SELECT * FROM memberships WHERE (visible OR EXISTS (SELECT 1 FROM reader WHERE id = ?3))
       AND (?4 IS NULL OR (role = 'captain', joined_at, id) < (?4, ?5, ?6))
     ORDER BY role = 'captain' DESC, joined_at DESC, id DESC
     LIMIT 21`,
  )
    .bind(
      viewer?.id ?? null,
      c.get("session")?.token_hash ?? null,
      parsed.data,
      cursor ? Number(cursor.role === "captain") : null,
      cursor?.joinedAt ?? null,
      cursor?.id ?? null,
    )
    .all<PlayerTeamRow>();
  const rows = result.results.slice(0, 20);
  const last = rows.at(-1);
  const response: PlayerTeamsResponse = {
    nextCursor:
      result.results.length > 20 && last
        ? encodeCursor({
            id: last.id,
            joinedAt: last.joined_at,
            role: last.role,
          })
        : null,
    teams: rows.map((row) => ({
      id: row.id,
      name: row.visible ? row.name : "",
      tag: row.visible ? row.tag : "",
      game: row.game,
      iconPixels: row.visible ? row.icon_pixels : null,
      ...(!row.visible ? { hidden: true } : {}),
      position: row.position,
      role: row.role,
      joinedAt: row.joined_at,
    })),
  };
  return c.json(response);
});
