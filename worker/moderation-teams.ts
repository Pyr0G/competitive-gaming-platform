import { Hono } from "hono";
import { z } from "zod";
import {
  sanctionHours,
  teamStatuses,
  type ModeratedTeamsResponse,
  type TeamStatus,
} from "../shared/moderation";
import {
  ADMIN_PAGE_SIZE,
  adminActorSql,
  adminCursor,
  adminPage,
  assertCurrentAdmin,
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
  statusRevisionSql,
  toModeratedTeam,
  type ModeratedTeamRow,
} from "./moderation-shared";
import { sanctionExpiry } from "./sanctions";

const statusSchema = z
  .object({
    status: z.enum(teamStatuses),
    expectedStatus: z.enum(teamStatuses),
    expectedRevision: z.int().nonnegative(),
    reason: reasonSchema,
    durationHours: z.literal(sanctionHours).optional(),
  })
  .strict()
  .refine(
    (body) => body.status === "suspended" || body.durationHours === undefined,
  );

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
       AND (?2 <> 'active' OR teams.status = 'approved')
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
    const tokenHash = c.get("session").token_hash;
    const timestamp = now();
    const suspendedUntil = sanctionExpiry(timestamp, body.durationHours);
    const change =
      body.status === "active"
        ? c.env.DB.prepare(
            `DELETE FROM team_moderation
             WHERE team_id = (
               SELECT teams.id FROM teams
               JOIN current_team_moderation ON current_team_moderation.team_id = teams.id
               WHERE teams.id = ? AND ${statusRevisionSql} = ? AND current_team_moderation.status = ?
             ) AND EXISTS (${adminActorSql})`,
          ).bind(
            teamId,
            body.expectedRevision,
            body.expectedStatus,
            actorId,
            tokenHash,
          )
        : c.env.DB.prepare(
            `INSERT INTO team_moderation (team_id, status, reason, updated_by, updated_at, suspended_until)
             SELECT teams.id, ?, ?, ?, ?, ? FROM teams
             LEFT JOIN current_team_moderation AS team_moderation ON team_moderation.team_id = teams.id
             WHERE teams.id = ? AND COALESCE(team_moderation.status, 'active') = ?
               AND ${statusRevisionSql} = ?
               AND EXISTS (${adminActorSql})
             ON CONFLICT(team_id) DO UPDATE SET status = excluded.status, reason = excluded.reason,
               updated_by = excluded.updated_by, updated_at = excluded.updated_at,
               suspended_until = excluded.suspended_until`,
          ).bind(
            body.status,
            body.reason,
            actorId,
            timestamp,
            suspendedUntil,
            teamId,
            body.expectedStatus,
            body.expectedRevision,
            actorId,
            tokenHash,
          );
    const [result] = await c.env.DB.batch([
      change,
      logTeamAction(
        c,
        teamId,
        statusActions[body.status],
        body.reason,
        timestamp,
        suspendedUntil,
      ),
    ]);
    if (!result.meta.changes) {
      await assertCurrentAdmin(c);
      const exists = await c.env.DB.prepare("SELECT 1 FROM teams WHERE id = ?")
        .bind(teamId)
        .first();
      if (!exists) fail(404, "NOT_FOUND");
      fail(409, "CONFLICT");
    }
    return c.json({});
  },
);
