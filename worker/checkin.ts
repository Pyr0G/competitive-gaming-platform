import { Hono, type Context } from "hono";
import { z } from "zod";
import {
  checkInMinutes,
  tournamentIdPattern,
  type CheckInPhase,
  type CheckInResponse,
  type CheckInTeam,
  type RegistrationStatus,
} from "../shared/checkin";
import {
  activeSessionSql,
  adminActorSql,
  assertCurrentAdmin,
  csrfGuard,
  fail,
  now,
  readJson,
  requestKey,
  requireAdmin,
  requireAuth,
  throttle,
  type AppEnv,
} from "./core";

export const visibleTeamSql = `teams.status = 'approved' AND NOT EXISTS (
  SELECT 1 FROM team_moderation WHERE team_moderation.team_id = teams.id AND team_moderation.status = 'suspended')`;

export interface TeamRow {
  id: string;
  name: string;
  tag: string;
  icon_pixels: string | null;
}

interface WindowRow {
  slots: number;
  opens_at: string;
  closes_at: string;
  finalized_at: string | null;
}

interface RegistrationRow extends TeamRow {
  own: number;
  status: RegistrationStatus;
  waitlist_position: number | null;
  registered_at: string;
  checked_in_at: string | null;
}

export function toTeam(row: TeamRow): CheckInTeam {
  return {
    id: row.id,
    name: row.name,
    tag: row.tag,
    iconPixels: row.icon_pixels,
  };
}

export function tournamentParam(c: Context<AppEnv>) {
  const id = c.req.param("id") ?? "";
  if (!tournamentIdPattern.test(id)) fail(404, "NOT_FOUND");
  return id;
}

function phase(row: WindowRow, at: string): CheckInPhase {
  if (row.finalized_at || row.closes_at <= at) return "closed";
  return row.opens_at > at ? "scheduled" : "open";
}

const teamBody = z.object({ teamId: z.uuid() }).strict();

const windowBody = z
  .object({
    slots: z.number().int().min(2).max(64),
    opensAt: z.iso.datetime({ offset: true }).optional(),
  })
  .strict();

const promoteSql = `UPDATE tournament_registrations
  SET status = CASE WHEN checked_in_at IS NULL THEN 'registered' ELSE 'checked_in' END,
    waitlist_position = NULL
  WHERE tournament_id = ?1 AND team_id = (
    SELECT r.team_id FROM tournament_registrations r JOIN teams ON teams.id = r.team_id
    WHERE r.tournament_id = ?1 AND r.status = 'waitlist' AND ${visibleTeamSql}
    ORDER BY r.waitlist_position LIMIT 1)
  AND (SELECT COUNT(*) FROM tournament_registrations
    WHERE tournament_id = ?1 AND status IN ('registered', 'checked_in'))
    < (SELECT slots FROM tournament_checkins WHERE tournament_id = ?1 AND finalized_at IS NULL)`;

export async function finalizeIfDue(db: D1Database, tournamentId: string) {
  const stamp = now();
  const claimed = `EXISTS (SELECT 1 FROM tournament_checkins
    WHERE tournament_id = ?1 AND finalized_at = ?2)`;
  await db.batch([
    db
      .prepare(
        `UPDATE tournament_checkins SET finalized_at = ?2, updated_at = ?2
         WHERE tournament_id = ?1 AND finalized_at IS NULL AND closes_at <= ?2`,
      )
      .bind(tournamentId, stamp),
    db
      .prepare(
        `UPDATE tournament_registrations SET status = 'disqualified_noshow'
         WHERE tournament_id = ?1 AND status = 'registered' AND ${claimed}`,
      )
      .bind(tournamentId, stamp),
    db
      .prepare(
        `UPDATE tournament_registrations SET status = 'checked_in', waitlist_position = NULL
         WHERE tournament_id = ?1 AND ${claimed} AND team_id IN (
           SELECT r.team_id FROM tournament_registrations r JOIN teams ON teams.id = r.team_id
           WHERE r.tournament_id = ?1 AND r.status = 'waitlist' AND r.checked_in_at IS NOT NULL
             AND ${visibleTeamSql}
           ORDER BY r.waitlist_position
           LIMIT MAX(0, COALESCE((SELECT slots FROM tournament_checkins WHERE tournament_id = ?1), 0)
             - (SELECT COUNT(*) FROM tournament_registrations
                WHERE tournament_id = ?1 AND status = 'checked_in')))`,
      )
      .bind(tournamentId, stamp),
  ]);
}

export async function captainTeams(
  db: D1Database,
  userId: string,
  excludeTournament: string | null,
) {
  const result = await db
    .prepare(
      `SELECT teams.id, teams.name, teams.tag, teams.icon_pixels FROM teams
       WHERE teams.captain_id = ?1 AND ${visibleTeamSql}
         AND NOT EXISTS (SELECT 1 FROM tournament_registrations r
           WHERE r.tournament_id = ?2 AND r.team_id = teams.id)
       ORDER BY teams.name_key LIMIT 20`,
    )
    .bind(userId, excludeTournament ?? "")
    .all<TeamRow>();
  return result.results.map(toTeam);
}

async function readState(
  c: Context<AppEnv>,
  tournamentId: string,
): Promise<CheckInResponse> {
  const db = c.env.DB;
  const viewer = c.get("account");
  const at = now();
  const [window, registrations] = await db.batch<WindowRow | RegistrationRow>([
    db
      .prepare(
        "SELECT slots, opens_at, closes_at, finalized_at FROM tournament_checkins WHERE tournament_id = ?",
      )
      .bind(tournamentId),
    db
      .prepare(
        `SELECT teams.id, teams.name, teams.tag, teams.icon_pixels, teams.captain_id = ?2 AS own,
           r.status, r.waitlist_position, r.registered_at, r.checked_in_at
         FROM tournament_registrations r JOIN teams ON teams.id = r.team_id
         WHERE r.tournament_id = ?1 AND (${visibleTeamSql} OR teams.captain_id = ?2 OR ?3 = 1)
         ORDER BY CASE r.status WHEN 'checked_in' THEN 0 WHEN 'registered' THEN 1
           WHEN 'waitlist' THEN 2 ELSE 3 END, r.waitlist_position, r.registered_at, teams.id
         LIMIT 200`,
      )
      .bind(tournamentId, viewer?.id ?? "", viewer?.isAdmin ? 1 : 0),
  ]);
  const row = window.results[0] as WindowRow | undefined;
  return {
    window: row
      ? {
          slots: row.slots,
          opensAt: row.opens_at,
          closesAt: row.closes_at,
          finalizedAt: row.finalized_at,
          phase: phase(row, at),
        }
      : null,
    registrations: (registrations.results as RegistrationRow[]).map((item) => ({
      team: toTeam(item),
      own: item.own === 1,
      status: item.status,
      waitlistPosition: item.waitlist_position,
      registeredAt: item.registered_at,
      checkedInAt: item.checked_in_at,
    })),
    captainTeams:
      viewer && row && phase(row, at) !== "closed"
        ? await captainTeams(db, viewer.id, tournamentId)
        : [],
    serverTime: at,
  };
}

async function respond(c: Context<AppEnv>, tournamentId: string, status = 200) {
  return c.json(await readState(c, tournamentId), status as 200);
}

async function registrationConflict(
  c: Context<AppEnv>,
  tournamentId: string,
  teamId: string,
): Promise<never> {
  const db = c.env.DB;
  const [window, existing, team] = await db.batch<
    WindowRow | { status: RegistrationStatus } | { captain_id: string }
  >([
    db
      .prepare(
        "SELECT slots, opens_at, closes_at, finalized_at FROM tournament_checkins WHERE tournament_id = ?",
      )
      .bind(tournamentId),
    db
      .prepare(
        "SELECT status FROM tournament_registrations WHERE tournament_id = ? AND team_id = ?",
      )
      .bind(tournamentId, teamId),
    db.prepare("SELECT captain_id FROM teams WHERE id = ?").bind(teamId),
  ]);
  const owner = team.results[0] as { captain_id: string } | undefined;
  if (!owner || owner.captain_id !== c.get("account").id)
    fail(403, "FORBIDDEN");
  const row = window.results[0] as WindowRow | undefined;
  if (!row || phase(row, now()) === "closed") fail(409, "CHECKIN_CLOSED");
  const current = existing.results[0] as
    { status: RegistrationStatus } | undefined;
  if (current?.status === "checked_in") fail(409, "ALREADY_CHECKED_IN");
  if (current) fail(409, "ALREADY_REGISTERED");
  fail(409, "TEAM_NOT_ELIGIBLE");
}

export const checkinRoutes = new Hono<AppEnv>();

checkinRoutes.get("/tournaments/:id/checkin", async (c) => {
  const tournamentId = tournamentParam(c);
  await throttle(
    c,
    `checkin:read:${c.get("account")?.id ?? requestKey(c)}`,
    120,
    60,
  );
  await finalizeIfDue(c.env.DB, tournamentId);
  return respond(c, tournamentId);
});

checkinRoutes.put(
  "/admin/tournaments/:id/checkin",
  requireAuth,
  requireAdmin,
  csrfGuard,
  async (c) => {
    const tournamentId = tournamentParam(c);
    const account = c.get("account");
    await throttle(c, `admin:checkin:${account.id}`, 60, 3600);
    const body = await readJson(c, windowBody);
    const opens = body.opensAt ? new Date(body.opensAt) : new Date();
    const closes = new Date(opens.getTime() + checkInMinutes * 60000);
    const result = await c.env.DB.prepare(
      `INSERT INTO tournament_checkins (tournament_id, slots, opens_at, closes_at, opened_by)
       SELECT ?, ?, ?, ?, users.id ${activeSessionSql} AND users.is_admin = 1
       ON CONFLICT (tournament_id) DO UPDATE SET slots = excluded.slots, opens_at = excluded.opens_at,
         closes_at = excluded.closes_at, finalized_at = NULL, opened_by = excluded.opened_by,
         updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`,
    )
      .bind(
        tournamentId,
        body.slots,
        opens.toISOString(),
        closes.toISOString(),
        account.id,
        c.get("session").token_hash,
      )
      .run();
    if (result.meta.changes !== 1) {
      await assertCurrentAdmin(c);
      fail(409, "CONFLICT");
    }
    await c.env.DB.prepare(promoteSql).bind(tournamentId).run();
    return respond(c, tournamentId);
  },
);

checkinRoutes.post(
  "/admin/tournaments/:id/checkin/close",
  requireAuth,
  requireAdmin,
  csrfGuard,
  async (c) => {
    const tournamentId = tournamentParam(c);
    const account = c.get("account");
    await throttle(c, `admin:checkin:${account.id}`, 60, 3600);
    const at = Date.now();
    const result = await c.env.DB.prepare(
      `UPDATE tournament_checkins SET closes_at = ?, opens_at = MIN(opens_at, ?)
       WHERE tournament_id = ? AND finalized_at IS NULL AND EXISTS (${adminActorSql})`,
    )
      .bind(
        new Date(at).toISOString(),
        new Date(at - 1000).toISOString(),
        tournamentId,
        account.id,
        c.get("session").token_hash,
      )
      .run();
    if (result.meta.changes !== 1) {
      await assertCurrentAdmin(c);
      fail(409, "CHECKIN_CLOSED");
    }
    await finalizeIfDue(c.env.DB, tournamentId);
    return respond(c, tournamentId);
  },
);

checkinRoutes.post(
  "/tournaments/:id/registrations",
  requireAuth,
  csrfGuard,
  async (c) => {
    const tournamentId = tournamentParam(c);
    const account = c.get("account");
    await throttle(c, `checkin:register:${account.id}`, 30, 3600);
    const { teamId } = await readJson(c, teamBody);
    await finalizeIfDue(c.env.DB, tournamentId);
    const queueSize = `(SELECT COUNT(*) FROM tournament_registrations r
      WHERE r.tournament_id = c.tournament_id AND r.status IN ('registered', 'checked_in'))`;
    const row = await c.env.DB.prepare(
      `INSERT INTO tournament_registrations (tournament_id, team_id, status, waitlist_position, registered_by)
       SELECT c.tournament_id, teams.id,
         CASE WHEN ${queueSize} < c.slots THEN 'registered' ELSE 'waitlist' END,
         CASE WHEN ${queueSize} < c.slots THEN NULL ELSE (
           SELECT COALESCE(MAX(r.waitlist_position), 0) + 1 FROM tournament_registrations r
           WHERE r.tournament_id = c.tournament_id) END,
         teams.captain_id
       FROM tournament_checkins c JOIN teams ON teams.id = ?
       WHERE c.tournament_id = ? AND c.finalized_at IS NULL AND c.closes_at > ?
         AND teams.captain_id = ? AND ${visibleTeamSql}
         AND EXISTS (SELECT 1 ${activeSessionSql})
       ON CONFLICT (tournament_id, team_id) DO NOTHING
       RETURNING status`,
    )
      .bind(
        teamId,
        tournamentId,
        now(),
        account.id,
        account.id,
        c.get("session").token_hash,
      )
      .first<{ status: RegistrationStatus }>();
    if (!row) return registrationConflict(c, tournamentId, teamId);
    return respond(c, tournamentId, 201);
  },
);

checkinRoutes.delete(
  "/tournaments/:id/registrations/:teamId",
  requireAuth,
  csrfGuard,
  async (c) => {
    const tournamentId = tournamentParam(c);
    const team = z.uuid().safeParse(c.req.param("teamId"));
    if (!team.success) fail(404, "NOT_FOUND");
    const account = c.get("account");
    await throttle(c, `checkin:register:${account.id}`, 30, 3600);
    const [removed] = await c.env.DB.batch([
      c.env.DB.prepare(
        `DELETE FROM tournament_registrations
         WHERE tournament_id = ? AND team_id = ? AND status <> 'disqualified_noshow'
           AND EXISTS (SELECT 1 FROM tournament_checkins
             WHERE tournament_id = ? AND finalized_at IS NULL)
           AND EXISTS (SELECT 1 FROM teams WHERE id = ? AND captain_id = ?)
           AND EXISTS (SELECT 1 ${activeSessionSql})`,
      ).bind(
        tournamentId,
        team.data,
        tournamentId,
        team.data,
        account.id,
        account.id,
        c.get("session").token_hash,
      ),
      c.env.DB.prepare(promoteSql).bind(tournamentId),
    ]);
    if (removed.meta.changes !== 1) fail(404, "NOT_FOUND");
    return respond(c, tournamentId);
  },
);

checkinRoutes.post(
  "/tournaments/:id/check-in",
  requireAuth,
  csrfGuard,
  async (c) => {
    const tournamentId = tournamentParam(c);
    const account = c.get("account");
    await throttle(c, `checkin:confirm:${account.id}`, 30, 3600);
    const { teamId } = await readJson(c, teamBody);
    await finalizeIfDue(c.env.DB, tournamentId);
    const at = now();
    const row = await c.env.DB.prepare(
      `UPDATE tournament_registrations SET checked_in_at = ?,
         status = CASE WHEN status = 'registered' THEN 'checked_in' ELSE status END
       WHERE tournament_id = ? AND team_id = ? AND status IN ('registered', 'waitlist')
         AND checked_in_at IS NULL
         AND EXISTS (SELECT 1 FROM tournament_checkins c WHERE c.tournament_id = ?
           AND c.finalized_at IS NULL AND c.opens_at <= ? AND c.closes_at > ?)
         AND EXISTS (SELECT 1 FROM teams WHERE id = ? AND captain_id = ? AND ${visibleTeamSql})
         AND EXISTS (SELECT 1 ${activeSessionSql})
       RETURNING status`,
    )
      .bind(
        at,
        tournamentId,
        teamId,
        tournamentId,
        at,
        at,
        teamId,
        account.id,
        account.id,
        c.get("session").token_hash,
      )
      .first<{ status: RegistrationStatus }>();
    if (!row) {
      const state = await c.env.DB.prepare(
        `SELECT r.status, r.checked_in_at, c.opens_at, c.closes_at, c.finalized_at, teams.captain_id,
           ${visibleTeamSql} AS eligible
         FROM tournament_registrations r
         JOIN tournament_checkins c ON c.tournament_id = r.tournament_id
         JOIN teams ON teams.id = r.team_id
         WHERE r.tournament_id = ? AND r.team_id = ?`,
      )
        .bind(tournamentId, teamId)
        .first<{
          status: RegistrationStatus;
          checked_in_at: string | null;
          opens_at: string;
          closes_at: string;
          finalized_at: string | null;
          captain_id: string;
          eligible: number;
        }>();
      if (!state || state.captain_id !== account.id) fail(404, "NOT_FOUND");
      if (!state.eligible) fail(409, "TEAM_NOT_ELIGIBLE");
      if (state.checked_in_at) fail(409, "ALREADY_CHECKED_IN");
      fail(409, "CHECKIN_CLOSED");
    }
    return respond(c, tournamentId);
  },
);
