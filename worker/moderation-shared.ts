import { z } from "zod";
import type {
  AlertTemplate,
  ModeratedTeam,
  ModerationActionName,
  TeamAlertRecord,
  TeamStatus,
} from "../shared/moderation";
import { fail, type AppEnv } from "./core";
import type { Context } from "hono";

export interface ModeratedTeamRow {
  id: string;
  name: string;
  tag: string;
  captain_id: string | null;
  captain_username: string | null;
  member_count: number;
  created_at: string;
  status: TeamStatus;
  status_revision: number;
  status_reason: string | null;
  suspended_until: string | null;
  open_alerts: number;
}

export interface AlertRow {
  id: string;
  team_id: string;
  team_name: string;
  template: AlertTemplate;
  message: string;
  deadline_at: string;
  acknowledged_at: string | null;
  created_at: string;
  sender_username: string;
}

export const idSchema = z.uuid();

export const reasonSchema = z.string().trim().min(3).max(1000);

export const nameSchema = z
  .string()
  .trim()
  .max(64)
  .transform((value) => value.normalize("NFKC"))
  .refine(
    (value) =>
      [...value].length >= 3 &&
      [...value].length <= 32 &&
      /^[\p{L}\p{N}][\p{L}\p{M}\p{N} .'-]*$/u.test(value),
  );

export const tagSchema = z
  .string()
  .trim()
  .max(16)
  .transform((value) => value.normalize("NFKC").toUpperCase())
  .refine((value) => /^[A-Z0-9]{2,5}$/.test(value));

export function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) fail(400, "INVALID_INPUT");
  return result.data;
}

export function uniqueConflict(error: unknown): boolean {
  return (
    error instanceof Error && /UNIQUE constraint failed/.test(error.message)
  );
}

export const statusRevisionSql = `COALESCE((
  SELECT id FROM moderation_log WHERE team_id = teams.id AND action IN ('review', 'suspend', 'restore')
  ORDER BY id DESC LIMIT 1
), 0)`;

export const openAlertsSql = `(SELECT COUNT(*) FROM team_alerts
  WHERE team_alerts.team_id = teams.id AND team_alerts.acknowledged_at IS NULL)`;

export const moderatedTeamSql = `SELECT teams.id, teams.name, teams.tag,
  captain.id AS captain_id, captain.username AS captain_username,
  (SELECT COUNT(*) FROM team_members WHERE team_members.team_id = teams.id) AS member_count,
  teams.created_at,
  COALESCE(team_moderation.status, 'active') AS status,
  ${statusRevisionSql} AS status_revision,
  team_moderation.reason AS status_reason,
  team_moderation.suspended_until,
  ${openAlertsSql} AS open_alerts
  FROM teams
  LEFT JOIN users AS captain ON captain.id = teams.captain_id
  LEFT JOIN current_team_moderation AS team_moderation ON team_moderation.team_id = teams.id`;

export const alertSql = `SELECT team_alerts.id, team_alerts.team_id, teams.name AS team_name,
  team_alerts.template, team_alerts.message, team_alerts.deadline_at,
  team_alerts.acknowledged_at, team_alerts.created_at, sender.username AS sender_username
  FROM team_alerts
  JOIN teams ON teams.id = team_alerts.team_id
  JOIN retained_player_names AS sender ON sender.id = team_alerts.sender_id`;

export async function pendingTeamAlerts(db: D1Database, captainId: string) {
  const { results } = await db
    .prepare(
      `${alertSql} WHERE teams.captain_id = ? AND team_alerts.acknowledged_at IS NULL
     ORDER BY team_alerts.created_at DESC, team_alerts.id DESC LIMIT 20`,
    )
    .bind(captainId)
    .all<AlertRow>();
  return results.map(toAlert);
}

export function toModeratedTeam(row: ModeratedTeamRow): ModeratedTeam {
  return {
    id: row.id,
    name: row.name,
    tag: row.tag,
    captainId: row.captain_id,
    captainUsername: row.captain_username,
    memberCount: row.member_count,
    createdAt: row.created_at,
    status: row.status,
    statusRevision: row.status_revision,
    statusReason: row.status_reason,
    suspendedUntil: row.suspended_until,
    openAlerts: row.open_alerts,
  };
}

export function toAlert(row: AlertRow): TeamAlertRecord {
  return {
    id: row.id,
    teamId: row.team_id,
    teamName: row.team_name,
    template: row.template,
    message: row.message,
    deadlineAt: row.deadline_at,
    acknowledgedAt: row.acknowledged_at,
    createdAt: row.created_at,
    senderUsername: row.sender_username,
  };
}

export function logTeamAction(
  c: Context<AppEnv>,
  teamId: string,
  action: ModerationActionName,
  reason: string,
  timestamp: string,
  expiresAt: string | null = null,
) {
  return c.env.DB.prepare(
    `INSERT INTO moderation_log (actor_id, team_id, team_name, action, reason, created_at, expires_at)
     SELECT ?1, teams.id, teams.name, ?2, ?3, ?4, ?5 FROM teams WHERE teams.id = ?6 AND changes() > 0`,
  ).bind(c.get("account").id, action, reason, timestamp, expiresAt, teamId);
}
