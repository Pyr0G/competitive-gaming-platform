import { Hono } from "hono";
import type { AdminOverviewResponse } from "../shared/contracts";
import { requireAdmin, requireAuth, throttle, type AppEnv } from "./core";
import { providerMode, providers } from "./integrations";

interface CountRow {
  players: number;
  banned: number;
  open_reports: number;
  pending_teams: number;
  active_teams: number;
  restricted_teams: number;
  open_alerts: number;
  posts: number;
}

export const adminOverviewRouter = new Hono<AppEnv>();

adminOverviewRouter.get(
  "/admin/overview",
  requireAuth,
  requireAdmin,
  async (c) => {
    await throttle(c, `admin:overview:${c.get("account").id}`, 60, 60);
    const row = await c.env.DB.prepare(
      `SELECT
        (SELECT COUNT(*) FROM users WHERE deleted_at IS NULL AND banned_at IS NULL) AS players,
        (SELECT COUNT(*) FROM users WHERE deleted_at IS NULL AND banned_at IS NOT NULL) AS banned,
        (SELECT COUNT(*) FROM reports WHERE status = 'open') AS open_reports,
        (SELECT COUNT(*) FROM teams WHERE status = 'pending' AND captain_id IS NOT NULL) AS pending_teams,
        (SELECT COUNT(*) FROM teams WHERE status = 'approved'
          AND NOT EXISTS (SELECT 1 FROM team_moderation WHERE team_id = teams.id)) AS active_teams,
        (SELECT COUNT(*) FROM team_moderation) AS restricted_teams,
        (SELECT COUNT(*) FROM team_alerts WHERE acknowledged_at IS NULL) AS open_alerts,
        (SELECT COUNT(*) FROM posts) AS posts`,
    ).first<CountRow>();
    const counts = row!;
    const response: AdminOverviewResponse = {
      players: counts.players,
      banned: counts.banned,
      openReports: counts.open_reports,
      pendingTeams: counts.pending_teams,
      activeTeams: counts.active_teams,
      restrictedTeams: counts.restricted_teams,
      openAlerts: counts.open_alerts,
      posts: counts.posts,
      integrations: providers.map((provider) => ({
        provider,
        mode: providerMode(c.env, provider),
      })),
    };
    return c.json(response);
  },
);
