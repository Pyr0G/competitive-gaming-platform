import { Hono } from "hono";
import { z } from "zod";
import type {
  BannedUsersResponse,
  ModerationActionName,
  ModerationLogEntry,
  ModerationLogResponse,
} from "../shared/moderation";
import {
  ADMIN_PAGE_SIZE,
  adminCursor,
  adminPage,
  requireAdmin,
  requireAuth,
  throttle,
  type AppEnv,
} from "./core";
import { parse } from "./moderation-shared";

interface LogRow {
  id: number;
  actor_username: string;
  nominee_username: string | null;
  decided_by_username: string | null;
  decided_at: string | null;
  outcome: NonNullable<ModerationLogEntry["handover"]>["outcome"];
  team_id: string | null;
  team_exists: number;
  team_name: string;
  action: ModerationActionName;
  reason: string;
  expires_at: string | null;
  created_at: string;
}

interface BanRow {
  id: string;
  username: string;
  created_at: string;
  banned_until: string | null;
  ban_reason: string | null;
}

export const auditRouter = new Hono<AppEnv>();

auditRouter.get(
  "/admin/moderation/log",
  requireAuth,
  requireAdmin,
  async (c) => {
    const after = c.req.query("cursor")
      ? parse(
          z.coerce.number().int().positive().max(Number.MAX_SAFE_INTEGER),
          c.req.query("cursor"),
        )
      : 0;
    await throttle(c, `admin-read:${c.get("account").id}`, 120, 60);
    const { results } = await c.env.DB.prepare(
      `SELECT moderation_log.id, actor.username AS actor_username, moderation_log.team_id,
         nominee.username AS nominee_username, decider.username AS decided_by_username, terminal.decided_at, COALESCE(terminal.outcome, 'pending') AS outcome,
         teams.id IS NOT NULL AS team_exists, moderation_log.team_name, moderation_log.action, moderation_log.reason, moderation_log.created_at, moderation_log.expires_at
       FROM moderation_log JOIN retained_player_names AS actor ON actor.id = moderation_log.actor_id
       LEFT JOIN retained_player_names nominee ON nominee.id = moderation_log.nominee_id
       LEFT JOIN team_handover_outcomes terminal ON terminal.offer_id = moderation_log.handover_offer_id
       LEFT JOIN retained_player_names decider ON decider.id = terminal.decided_by
       LEFT JOIN teams ON teams.id = moderation_log.team_id
       WHERE (?1 = 0 OR moderation_log.id < ?1)
       ORDER BY moderation_log.id DESC LIMIT ${ADMIN_PAGE_SIZE + 1}`,
    )
      .bind(after)
      .all<LogRow>();
    const rows = results.slice(0, ADMIN_PAGE_SIZE);
    const response: ModerationLogResponse = {
      entries: rows.map((row) => ({
        id: row.id,
        actorUsername: row.actor_username,
        teamId: row.team_id,
        teamExists: Boolean(row.team_exists),
        teamName: row.team_name,
        action: row.action,
        ...(row.nominee_username !== null
          ? {
              handover: {
                nomineeUsername: row.nominee_username,
                decidedByUsername: row.decided_by_username,
                decidedAt: row.decided_at,
                outcome: row.outcome,
              },
            }
          : {}),
        reason: row.reason,
        expiresAt: row.expires_at,
        createdAt: row.created_at,
      })),
      nextCursor:
        results.length > ADMIN_PAGE_SIZE ? String(rows.at(-1)!.id) : null,
    };
    return c.json(response);
  },
);

auditRouter.get("/admin/bans", requireAuth, requireAdmin, async (c) => {
  const after = adminCursor(c.req.query("cursor"));
  await throttle(c, `admin-read:${c.get("account").id}`, 120, 60);
  const { results } = await c.env.DB.prepare(
    `SELECT id, username, banned_at AS created_at, banned_until, ban_reason FROM banned_users
     WHERE (?1 = '' OR banned_at < ?1 OR (banned_at = ?1 AND id < ?2))
     ORDER BY banned_at DESC, id DESC LIMIT ${ADMIN_PAGE_SIZE + 1}`,
  )
    .bind(after?.createdAt ?? "", after?.id ?? "")
    .all<BanRow>();
  const page = adminPage(results);
  const response: BannedUsersResponse = {
    users: page.rows.map((row) => ({
      id: row.id,
      username: row.username,
      bannedAt: row.created_at,
      bannedUntil: row.banned_until,
      banReason: row.ban_reason,
    })),
    nextCursor: page.nextCursor,
  };
  return c.json(response);
});
