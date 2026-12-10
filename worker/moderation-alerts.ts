import { Hono } from "hono";
import { z } from "zod";
import {
  alertDeadlineHours,
  alertTemplates,
  type TeamAlertsResponse,
  type TeamStatusResponse,
} from "../shared/moderation";
import {
  csrfGuard,
  fail,
  newId,
  now,
  readJson,
  requireAdmin,
  requireAuth,
  throttle,
  type AppEnv,
} from "./core";
import {
  alertSql,
  idSchema,
  logTeamAction,
  parse,
  toAlert,
  type AlertRow,
} from "./moderation-shared";

const alertSchema = z
  .object({
    template: z.enum(alertTemplates),
    message: z.string().trim().min(10).max(600),
    deadlineHours: z
      .number()
      .refine((value) =>
        (alertDeadlineHours as readonly number[]).includes(value),
      ),
  })
  .strict();

export const alertsRouter = new Hono<AppEnv>();

alertsRouter.post(
  "/admin/teams/:id/alerts",
  requireAuth,
  requireAdmin,
  csrfGuard,
  async (c) => {
    const teamId = parse(idSchema, c.req.param("id"));
    const body = await readJson(c, alertSchema);
    const actorId = c.get("account").id;
    await throttle(c, `admin-write:${actorId}`, 30, 60);
    const timestamp = now();
    const deadline = new Date(
      Date.now() + body.deadlineHours * 3600000,
    ).toISOString();
    const [result] = await c.env.DB.batch([
      c.env.DB.prepare(
        `INSERT INTO team_alerts (id, team_id, sender_id, template, message, deadline_at, created_at)
         SELECT ?1, teams.id, ?2, ?3, ?4, ?5, ?6 FROM teams WHERE teams.id = ?7`,
      ).bind(
        newId(),
        actorId,
        body.template,
        body.message,
        deadline,
        timestamp,
        teamId,
      ),
      logTeamAction(c, teamId, "alert", body.message, timestamp),
    ]);
    if (!result.meta.changes) fail(404, "NOT_FOUND");
    return c.json({}, 201);
  },
);

alertsRouter.get(
  "/admin/teams/:id/alerts",
  requireAuth,
  requireAdmin,
  async (c) => {
    const teamId = parse(idSchema, c.req.param("id"));
    await throttle(c, `admin-read:${c.get("account").id}`, 120, 60);
    const { results } = await c.env.DB.prepare(
      `${alertSql} WHERE team_alerts.team_id = ?1
       ORDER BY team_alerts.created_at DESC, team_alerts.id DESC LIMIT 50`,
    )
      .bind(teamId)
      .all<AlertRow>();
    const response: TeamAlertsResponse = { alerts: results.map(toAlert) };
    return c.json(response);
  },
);

alertsRouter.get("/me/team-alerts", requireAuth, async (c) => {
  const accountId = c.get("account").id;
  await throttle(c, `team-alerts:${accountId}`, 120, 60);
  const { results } = await c.env.DB.prepare(
    `${alertSql} WHERE teams.captain_id = ?1
     ORDER BY team_alerts.created_at DESC, team_alerts.id DESC LIMIT 20`,
  )
    .bind(accountId)
    .all<AlertRow>();
  const response: TeamAlertsResponse = { alerts: results.map(toAlert) };
  return c.json(response);
});

alertsRouter.post(
  "/team-alerts/:id/acknowledge",
  requireAuth,
  csrfGuard,
  async (c) => {
    const alertId = parse(idSchema, c.req.param("id"));
    const accountId = c.get("account").id;
    await throttle(c, `team-alerts:ack:${accountId}`, 30, 60);
    const result = await c.env.DB.prepare(
      `UPDATE team_alerts SET acknowledged_at = ?1, acknowledged_by = ?2
       WHERE id = ?3 AND acknowledged_at IS NULL
         AND team_id IN (SELECT id FROM teams WHERE captain_id = ?2)`,
    )
      .bind(now(), accountId, alertId)
      .run();
    if (!result.meta.changes) fail(404, "NOT_FOUND");
    return c.json({});
  },
);

alertsRouter.get("/teams/:id/moderation", requireAuth, async (c) => {
  const account = c.get("account");
  await throttle(c, `team-status:${account.id}`, 120, 60);
  const teamId = z.uuid().safeParse(c.req.param("id"));
  if (!teamId.success) fail(404, "NOT_FOUND");
  const row = await c.env.DB.prepare(
    `SELECT COALESCE(team_moderation.status, 'active') AS status
     FROM teams LEFT JOIN team_moderation ON team_moderation.team_id = teams.id
     WHERE teams.id = ?1
       AND (teams.status = 'approved' OR teams.captain_id = ?2 OR ?3 = 1)`,
  )
    .bind(teamId.data, account.id, Number(account.isAdmin))
    .first<TeamStatusResponse>();
  if (!row) fail(404, "NOT_FOUND");
  return c.json(row);
});
