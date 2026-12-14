import { Hono, type Context } from "hono";
import { z } from "zod";
import type { LineupHistory, LineupHistoryPage } from "../shared/lineups";
import {
  decodeCursor,
  encodeCursor,
  requestKey,
  throttle,
  type AppEnv,
} from "./core";
import { idSchema, parse } from "./moderation-shared";

export const lineupsRouter = new Hono<AppEnv>();

interface HistoryRow {
  id: string;
  event_id: string;
  status: LineupHistory["status"];
  name: string;
  game: LineupHistory["game"];
  best_of: LineupHistory["bestOf"];
  created_at: string;
  team_id: string;
  team_name: string;
  team_tag: string;
  opponent: string | null;
  lineup: string;
  score: number;
  opponent_score: number;
  confirmed_at: string | null;
}

function toHistory(row: HistoryRow): LineupHistory {
  return {
    id: row.id,
    eventId: row.event_id,
    status: row.status,
    name: row.name,
    game: row.game,
    bestOf: row.best_of,
    createdAt: row.created_at,
    team: { id: row.team_id, name: row.team_name, tag: row.team_tag },
    opponent: row.opponent ? JSON.parse(row.opponent) : null,
    lineup: JSON.parse(row.lineup),
    result: row.confirmed_at
      ? {
          score: row.score,
          opponentScore: row.opponent_score,
          confirmedAt: row.confirmed_at,
        }
      : null,
  };
}

const publicEntries = `WITH visible AS NOT MATERIALIZED (
  SELECT x.event_id, x.team_id,
    CASE WHEN edits.id IS NULL THEN x.name ELSE COALESCE(t.name, ar.name) END AS name,
    CASE WHEN edits.id IS NULL THEN x.tag ELSE COALESCE(t.tag, ar.tag) END AS tag
  FROM lineup_team_snapshots x
  LEFT JOIN teams t ON t.id = x.team_id
  LEFT JOIN team_archives ar ON ar.id = x.team_id
  LEFT JOIN moderation_log edits ON edits.id = (
    SELECT MAX(id) FROM moderation_log WHERE team_id = x.team_id AND action = 'edit' AND id > x.edit_revision
  )
  WHERE ar.published = 1 OR (t.status = 'approved'
    AND NOT EXISTS (SELECT 1 FROM current_team_moderation WHERE team_id = t.id AND status = 'suspended'))
)`;

const pageSize = 20;
const cursorSchema = z.tuple([
  z.iso.datetime(),
  z.string().max(128),
  z.string().max(128),
]);

async function history(c: Context<AppEnv>, player: boolean) {
  await throttle(
    c,
    `lineups:history:${c.get("account")?.id ?? requestKey(c)}`,
    120,
    60,
  );
  const id = parse(idSchema, c.req.param("id"));
  const cursor = decodeCursor(c.req.query("cursor"), cursorSchema);
  const lookup = player
    ? `JOIN lineup_players p ON p.event_id = a.event_id AND p.team_id = a.team_id
       JOIN unbanned_users u ON u.id = p.user_id WHERE u.id = ?`
    : "WHERE a.team_id = ?";
  const after = cursor
    ? "AND (COALESCE(r.confirmed_at,e.created_at),e.id,COALESCE(r.id,e.id)) < (?,?,?)"
    : "";
  const result = await c.env.DB.prepare(
    `${publicEntries}, page AS MATERIALIZED (
    SELECT COALESCE(r.id,e.id) AS id, e.id AS event_id, e.status, e.name, e.game, r.best_of, e.created_at,
      a.team_id, a.name AS team_name, a.tag AS team_tag, r.confirmed_at,
      CASE WHEN a.team_id = r.team_id THEN r.opponent_id ELSE r.team_id END AS opponent_id,
      CASE WHEN a.team_id = r.team_id THEN r.score ELSE r.opponent_score END AS score,
      CASE WHEN a.team_id = r.team_id THEN r.opponent_score ELSE r.score END AS opponent_score
    FROM visible a JOIN lineup_events e ON e.id = a.event_id
    LEFT JOIN lineup_results r ON r.rowid IN (
      SELECT rowid FROM lineup_results WHERE event_id = e.id AND team_id = a.team_id
      UNION ALL
      SELECT rowid FROM lineup_results WHERE event_id = e.id AND opponent_id = a.team_id
    )
    ${lookup} AND e.status <> 'cancelled' ${after}
    ORDER BY COALESCE(r.confirmed_at,e.created_at) DESC, e.id DESC, COALESCE(r.id,e.id) DESC LIMIT ${pageSize + 1}
    )
    SELECT page.*,
      (SELECT json_object('id', team_id, 'name', name, 'tag', tag)
        FROM visible WHERE event_id = page.event_id AND team_id = page.opponent_id) AS opponent,
      (SELECT json_group_array(json_object(
          'id', member.id, 'username', member.username, 'position', roster.position, 'role', roster.role
        ) ORDER BY roster.role, roster.position, member.username_key)
        FROM lineup_players roster JOIN unbanned_users member ON member.id = roster.user_id
        WHERE roster.event_id = page.event_id AND roster.team_id = page.team_id) AS lineup
    FROM page ORDER BY COALESCE(confirmed_at,created_at) DESC, event_id DESC, id DESC`,
  )
    .bind(id, ...(cursor ?? []))
    .all<HistoryRow>();
  const events = result.results.slice(0, pageSize).map(toHistory);
  const last = events.at(-1);
  const nextCursor =
    result.results.length > pageSize && last
      ? encodeCursor([
          last.result?.confirmedAt ?? last.createdAt,
          last.eventId,
          last.id,
        ])
      : null;
  return c.json({ events, nextCursor } satisfies LineupHistoryPage);
}

lineupsRouter.get("/teams/:id/history", (c) => history(c, false));
lineupsRouter.get("/players/:id/history", (c) => history(c, true));
