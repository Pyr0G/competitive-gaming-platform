import { Hono, type Context } from "hono";
import { z } from "zod";
import {
  checkInMinutes,
  tournamentIdPattern,
  type CheckInPhase,
  type CheckInResponse,
  type CheckInTeam,
  type CheckInWindow,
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
  SELECT 1 FROM current_team_moderation m WHERE m.team_id = teams.id AND m.status = 'suspended')`;

const databaseNow = "strftime('%Y-%m-%dT%H:%M:%fZ','now')";

export interface TeamRow {
  id: string;
  name: string;
  tag: string;
  icon_pixels: string | null;
}

interface WindowRow {
  game: CheckInWindow["game"];
  format: CheckInWindow["format"];
  event_status: CheckInWindow["eventStatus"];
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
    game: z.enum(["cs2", "valorant"]).default("cs2"),
    format: z
      .enum(["single_elimination", "round_robin"])
      .default("single_elimination"),
    slots: z.number().int().min(2).max(64),
    opensAt: z.iso.datetime({ offset: true }).optional(),
  })
  .strict();

const endBody = z
  .object({ status: z.enum(["completed", "cancelled"]) })
  .strict();

export async function finalizeIfDue(db: D1Database, tournamentId: string) {
  await db
    .prepare(
      `UPDATE tournament_checkins SET finalized_at = ${databaseNow}, updated_at = ${databaseNow}
     WHERE tournament_id = ? AND finalized_at IS NULL AND closes_at <= ${databaseNow}`,
    )
    .bind(tournamentId)
    .run();
}

const distinctPlayersSql = `NOT EXISTS (
  SELECT 1 FROM team_members m
  JOIN team_members other ON other.user_id = m.user_id AND other.team_id <> m.team_id
  JOIN tournament_registrations r ON r.team_id = other.team_id AND r.tournament_id = c.tournament_id
  WHERE m.team_id = teams.id)`;

async function captainTeams(
  db: D1Database,
  userId: string,
  tournamentId: string,
) {
  const result = await db
    .prepare(
      `SELECT teams.id, teams.name, teams.tag, teams.icon_pixels FROM teams
       JOIN tournament_checkins c ON c.tournament_id = ?2
       JOIN eligible_lineup_teams t ON t.id = teams.id AND t.game = c.game
       WHERE teams.captain_id = ?1 AND ${distinctPlayersSql}
         AND NOT EXISTS (SELECT 1 FROM tournament_registrations r
           WHERE r.tournament_id = ?2 AND r.team_id = teams.id)
       ORDER BY teams.name_key LIMIT 20`,
    )
    .bind(userId, tournamentId)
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
  const [window, registrations, matches] = await db.batch<
    WindowRow | RegistrationRow | { match_id: string }
  >([
    db
      .prepare(
        `SELECT c.slots, c.opens_at, c.closes_at, c.finalized_at, c.game, c.format,
          COALESCE(e.status, 'active') AS event_status
         FROM tournament_checkins c LEFT JOIN lineup_events e ON e.id = c.tournament_id
         WHERE c.tournament_id = ?`,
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
    db
      .prepare(
        `SELECT match_id FROM match_lobbies WHERE tournament_id = ?
       ORDER BY created_at DESC, match_id LIMIT 256`,
      )
      .bind(tournamentId),
  ]);
  const row = window.results[0] as WindowRow | undefined;
  return {
    matchIds: (matches.results as { match_id: string }[]).map(
      (match) => match.match_id,
    ),
    window: row
      ? {
          game: row.game,
          format: row.format,
          eventStatus: row.event_status,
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

checkinRoutes.get("/tournaments/checkins", async (c) => {
  await throttle(
    c,
    `checkin:list:${c.get("account")?.id ?? requestKey(c)}`,
    120,
    60,
  );
  const rows = await c.env.DB.prepare(
    `SELECT c.tournament_id FROM tournament_checkins c LEFT JOIN lineup_events e ON e.id = c.tournament_id
     WHERE e.id IS NULL OR e.status = 'active'
     ORDER BY c.updated_at DESC, c.tournament_id LIMIT 100`,
  ).all<{ tournament_id: string }>();
  return c.json({
    tournamentIds: rows.results.map((row) => row.tournament_id),
  });
});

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
    if (closes.getTime() <= Date.now() || closes.getUTCFullYear() > 9999)
      fail(400, "INVALID_INPUT");
    const result = await c.env.DB.prepare(
      `INSERT INTO tournament_checkins (tournament_id, slots, game, format, opens_at, closes_at, opened_by)
       SELECT ?, ?, ?, ?, ?, ?, users.id ${activeSessionSql} AND users.is_admin = 1
         AND NOT EXISTS (SELECT 1 FROM lineup_events WHERE id = ?)
       ON CONFLICT (tournament_id) DO UPDATE SET slots = excluded.slots, game = excluded.game,
         format = excluded.format, opens_at = excluded.opens_at, closes_at = excluded.closes_at,
         opened_by = excluded.opened_by, updated_at = ${databaseNow}
       WHERE finalized_at IS NULL AND tournament_checkins.closes_at > ${databaseNow}
         AND NOT EXISTS (SELECT 1 FROM tournament_registrations WHERE tournament_id = excluded.tournament_id)`,
    )
      .bind(
        tournamentId,
        body.slots,
        body.game,
        body.format,
        opens.toISOString(),
        closes.toISOString(),
        account.id,
        c.get("session").token_hash,
        tournamentId,
      )
      .run();
    if (result.meta.changes !== 1) {
      await assertCurrentAdmin(c);
      fail(409, "CONFLICT");
    }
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
    const result = await c.env.DB.prepare(
      `UPDATE tournament_checkins SET closes_at = MIN(closes_at, ${databaseNow}),
         opens_at = MIN(opens_at, strftime('%Y-%m-%dT%H:%M:%fZ','now','-1 second')),
         finalized_at = ${databaseNow}, updated_at = ${databaseNow}
       WHERE tournament_id = ? AND finalized_at IS NULL AND EXISTS (${adminActorSql})
       RETURNING finalized_at`,
    )
      .bind(tournamentId, account.id, c.get("session").token_hash)
      .first();
    if (!result) {
      await assertCurrentAdmin(c);
      fail(409, "CHECKIN_CLOSED");
    }
    return respond(c, tournamentId);
  },
);

checkinRoutes.post(
  "/admin/tournaments/:id/checkin/end",
  requireAuth,
  requireAdmin,
  csrfGuard,
  async (c) => {
    const tournamentId = tournamentParam(c);
    const account = c.get("account");
    await throttle(c, `admin:checkin:${account.id}`, 60, 3600);
    const { status } = await readJson(c, endBody);
    await finalizeIfDue(c.env.DB, tournamentId);
    const result = await c.env.DB.prepare(
      `UPDATE lineup_events SET status = ? WHERE id = ? AND status = 'active'
         AND EXISTS (SELECT 1 FROM tournament_checkins WHERE tournament_id = lineup_events.id AND finalized_at IS NOT NULL)
         AND (? = 'cancelled' OR NOT EXISTS (
           SELECT 1 FROM match_lobbies l WHERE l.tournament_id = lineup_events.id
             AND (l.status <> 'verified' OR EXISTS (
               SELECT 1 FROM match_disputes d WHERE d.match_id = l.match_id AND d.status = 'open'))))
         AND EXISTS (${adminActorSql}) RETURNING id`,
    )
      .bind(
        status,
        tournamentId,
        status,
        account.id,
        c.get("session").token_hash,
      )
      .first();
    if (!result) {
      await assertCurrentAdmin(c);
      fail(409, "CONFLICT");
    }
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
       JOIN eligible_lineup_teams t ON t.id = teams.id AND t.game = c.game
       WHERE c.tournament_id = ? AND c.finalized_at IS NULL AND c.closes_at > ${databaseNow}
         AND teams.captain_id = ? AND ${distinctPlayersSql}
         AND (SELECT COUNT(*) FROM tournament_registrations r WHERE r.tournament_id = c.tournament_id) < 200
         AND EXISTS (SELECT 1 ${activeSessionSql})
       ON CONFLICT (tournament_id, team_id) DO NOTHING
       RETURNING status`,
    )
      .bind(
        teamId,
        tournamentId,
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
    await finalizeIfDue(c.env.DB, tournamentId);
    const removed = await c.env.DB.prepare(
      `DELETE FROM tournament_registrations
         WHERE tournament_id = ? AND team_id = ? AND status <> 'disqualified_noshow'
           AND EXISTS (SELECT 1 FROM tournament_checkins
             WHERE tournament_id = ? AND finalized_at IS NULL AND closes_at > ${databaseNow})
           AND EXISTS (SELECT 1 FROM teams WHERE id = ? AND captain_id = ?)
           AND EXISTS (SELECT 1 ${activeSessionSql}) RETURNING team_id`,
    )
      .bind(
        tournamentId,
        team.data,
        tournamentId,
        team.data,
        account.id,
        account.id,
        c.get("session").token_hash,
      )
      .first();
    if (!removed) fail(404, "NOT_FOUND");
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
    const row = await c.env.DB.prepare(
      `UPDATE tournament_registrations SET checked_in_at = ${databaseNow},
         status = CASE WHEN status = 'registered' THEN 'checked_in' ELSE status END
       WHERE tournament_id = ? AND team_id = ? AND status IN ('registered', 'waitlist')
         AND checked_in_at IS NULL
         AND EXISTS (SELECT 1 FROM tournament_checkins c
           JOIN eligible_lineup_teams t ON t.game = c.game AND t.id = tournament_registrations.team_id
           WHERE c.tournament_id = tournament_registrations.tournament_id
             AND c.finalized_at IS NULL AND c.opens_at <= ${databaseNow} AND c.closes_at > ${databaseNow})
         AND EXISTS (SELECT 1 FROM teams WHERE id = tournament_registrations.team_id AND captain_id = ?)
         AND EXISTS (SELECT 1 ${activeSessionSql})
       RETURNING status`,
    )
      .bind(
        tournamentId,
        teamId,
        account.id,
        account.id,
        c.get("session").token_hash,
      )
      .first<{ status: RegistrationStatus }>();
    if (!row) {
      const state = await c.env.DB.prepare(
        `SELECT r.status, r.checked_in_at, c.opens_at, c.closes_at, c.finalized_at, teams.captain_id,
           EXISTS (SELECT 1 FROM eligible_lineup_teams t WHERE t.id = teams.id AND t.game = c.game) AS eligible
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
