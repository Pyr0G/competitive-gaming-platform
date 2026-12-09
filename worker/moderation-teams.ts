import { Hono } from "hono";
import { z } from "zod";
import { teamStatuses, type TeamStatus } from "../shared/moderation";
import type { ModeratedTeamsResponse } from "../shared/moderation";
import {
  ADMIN_PAGE_SIZE,
  adminCursor,
  adminPage,
  csrfGuard,
  fail,
  now,
  readJson,
  requireAdmin,
  requireAuth,
  throttle,
  type AppEnv,
} from "./core";
import {
  idSchema,
  logTeamAction,
  moderatedTeamSql,
  parse,
  reasonSchema,
  toModeratedTeam,
  type ModeratedTeamRow,
} from "./moderation-shared";

const statusSchema = z
  .object({ status: z.enum(teamStatuses), reason: reasonSchema })
  .strict();

const statusActions = {
  active: "restore",
  review: "review",
  suspended: "suspend",
} as const satisfies Record<TeamStatus, string>;

export const teamListRouter = new Hono<AppEnv>();

teamListRouter.get("/admin/teams", requireAuth, requireAdmin, async (c) => {
  const query = parse(z.string().trim().max(100), c.req.query("q") ?? "")
    .normalize("NFKC")
    .toLowerCase();
  const status = parse(
    z.enum(["all", ...teamStatuses]),
    c.req.query("status") ?? "all",
  );
  const after = adminCursor(c.req.query("cursor"));
  await throttle(c, `admin-read:${c.get("account").id}`, 120, 60);
  const { results } = await c.env.DB.prepare(
    `${moderatedTeamSql}
     WHERE (?1 = '' OR instr(teams.name_key, ?1) > 0 OR instr(teams.tag_key, ?1) > 0)
       AND (?2 = 'all' OR COALESCE(team_moderation.status, 'active') = ?2)
       AND (?3 = '' OR teams.created_at < ?3 OR (teams.created_at = ?3 AND teams.id < ?4))
     ORDER BY teams.created_at DESC, teams.id DESC LIMIT ${ADMIN_PAGE_SIZE + 1}`,
  )
    .bind(query, status, after?.createdAt ?? "", after?.id ?? "")
    .all<ModeratedTeamRow>();
  const page = adminPage(results);
  const response: ModeratedTeamsResponse = {
    teams: page.rows.map(toModeratedTeam),
    nextCursor: page.nextCursor,
  };
  return c.json(response);
});

teamListRouter.post(
  "/admin/teams/:id/status",
  requireAuth,
  requireAdmin,
  csrfGuard,
  async (c) => {
    const teamId = parse(idSchema, c.req.param("id"));
    const body = await readJson(c, statusSchema);
    const actorId = c.get("account").id;
    await throttle(c, `admin-write:${actorId}`, 30, 60);
    const exists = await c.env.DB.prepare("SELECT id FROM teams WHERE id = ?1")
      .bind(teamId)
      .first();
    if (!exists) fail(404, "NOT_FOUND");
    const timestamp = now();
    const change =
      body.status === "active"
        ? c.env.DB.prepare(
            "DELETE FROM team_moderation WHERE team_id = ?1",
          ).bind(teamId)
        : c.env.DB.prepare(
            `INSERT INTO team_moderation (team_id, status, reason, updated_by, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5)
             ON CONFLICT(team_id) DO UPDATE SET status = excluded.status, reason = excluded.reason,
               updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
          ).bind(teamId, body.status, body.reason, actorId, timestamp);
    const [result] = await c.env.DB.batch([
      change,
      logTeamAction(
        c,
        teamId,
        statusActions[body.status],
        body.reason,
        timestamp,
      ),
    ]);
    if (!result.meta.changes) fail(409, "CONFLICT");
    return c.json({});
  },
);
