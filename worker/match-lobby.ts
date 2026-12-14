import { Hono, type Context } from "hono";
import { z } from "zod";
import {
  faceitMatchIdPattern,
  matchIdPattern,
  tournamentIdPattern,
  validSeriesScore,
  type LobbyDispute,
  type LobbyResponse,
  type LobbySide,
  type MatchLobby,
} from "../shared/checkin";
import { postBannerUrl } from "../shared/post-banner";
import {
  activeSessionSql,
  assertCurrentAdmin,
  csrfGuard,
  fail,
  newId,
  now,
  readJson,
  requestKey,
  requireAdmin,
  requireAuth,
  throttle,
  type AppEnv,
} from "./core";
import { toTeam, visibleTeamSql, type TeamRow } from "./checkin";
import { faceitMatchResult } from "./match-sync";

export interface LobbyRow {
  match_id: string;
  tournament_id: string;
  team_a_id: string | null;
  team_b_id: string | null;
  best_of: 1 | 3 | 5;
  status: MatchLobby["status"];
  score_a: number | null;
  score_b: number | null;
  winner_team_id: string | null;
  verified_at: string | null;
  faceit_match_id: string | null;
  faceit_score_a: number | null;
  faceit_score_b: number | null;
  faceit_state: "finished" | "ongoing" | "scheduled" | null;
  faceit_source: "live" | "sandbox" | null;
  faceit_synced_at: string | null;
  next_match_id: string | null;
  next_slot: LobbySide | null;
}

interface ReportRow {
  team_id: string;
  score_a: number;
  score_b: number;
  proof_screenshot_url: string | null;
  reported_at: string;
}

export interface DisputeRow {
  id: string;
  match_id: string;
  team_id: string | null;
  reason: string;
  proof_screenshot_url: string | null;
  status: "open" | "resolved";
  resolution_score_a: number | null;
  resolution_score_b: number | null;
  resolution_note: string | null;
  created_at: string;
  resolved_at: string | null;
}

export const disputeColumns = `id, match_id, team_id, reason, proof_screenshot_url, status,
  resolution_score_a, resolution_score_b, resolution_note, created_at, resolved_at`;

export const proofUrlSchema = z
  .string()
  .max(2048)
  .transform((value, ctx) => {
    if (value.trim() === "") return null;
    const url = postBannerUrl(value);
    if (url) return url;
    ctx.addIssue({ code: "custom", message: "Invalid screenshot URL" });
    return z.NEVER;
  });

export function matchParam(c: Context<AppEnv>) {
  const id = c.req.param("id") ?? "";
  if (!matchIdPattern.test(id)) fail(404, "NOT_FOUND");
  return id;
}

function sideOf(row: LobbyRow, teamId: string | null): LobbySide | null {
  if (!teamId) return null;
  if (teamId === row.team_a_id) return "a";
  return teamId === row.team_b_id ? "b" : null;
}

export function toDispute(row: DisputeRow, lobby: LobbyRow): LobbyDispute {
  return {
    id: row.id,
    side: sideOf(lobby, row.team_id),
    reason: row.reason,
    proofUrl: postBannerUrl(row.proof_screenshot_url) ?? null,
    status: row.status,
    resolutionScoreA: row.resolution_score_a,
    resolutionScoreB: row.resolution_score_b,
    resolutionNote: row.resolution_note,
    createdAt: row.created_at,
    resolvedAt: row.resolved_at,
  };
}

export async function lobbyRow(db: D1Database, matchId: string) {
  return db
    .prepare("SELECT * FROM match_lobbies WHERE match_id = ?")
    .bind(matchId)
    .first<LobbyRow>();
}

export async function loadLobby(
  db: D1Database,
  matchId: string,
): Promise<MatchLobby | null> {
  const [lobbies, teams, reports, disputes] = await db.batch<
    LobbyRow | TeamRow | ReportRow | DisputeRow
  >([
    db.prepare("SELECT * FROM match_lobbies WHERE match_id = ?").bind(matchId),
    db
      .prepare(
        `SELECT teams.id, teams.name, teams.tag, teams.icon_pixels FROM teams
         JOIN match_lobbies l ON teams.id IN (l.team_a_id, l.team_b_id)
         WHERE l.match_id = ?`,
      )
      .bind(matchId),
    db
      .prepare(
        "SELECT team_id, score_a, score_b, proof_screenshot_url, reported_at FROM match_reports WHERE match_id = ?",
      )
      .bind(matchId),
    db
      .prepare(
        `SELECT ${disputeColumns} FROM match_disputes WHERE match_id = ?
         ORDER BY status = 'open' DESC, created_at DESC LIMIT 1`,
      )
      .bind(matchId),
  ]);
  const row = lobbies.results[0] as LobbyRow | undefined;
  if (!row) return null;
  const byId = new Map(
    (teams.results as TeamRow[]).map((team) => [team.id, toTeam(team)]),
  );
  const dispute = disputes.results[0] as DisputeRow | undefined;
  return {
    matchId: row.match_id,
    tournamentId: row.tournament_id,
    teamA: (row.team_a_id && byId.get(row.team_a_id)) || null,
    teamB: (row.team_b_id && byId.get(row.team_b_id)) || null,
    bestOf: row.best_of,
    status: row.status,
    scoreA: row.score_a,
    scoreB: row.score_b,
    winner: sideOf(row, row.winner_team_id),
    verifiedAt: row.verified_at,
    faceit: row.faceit_match_id
      ? {
          matchId: row.faceit_match_id,
          scoreA: row.faceit_score_a,
          scoreB: row.faceit_score_b,
          state: row.faceit_state,
          source: row.faceit_source,
          syncedAt: row.faceit_synced_at,
        }
      : null,
    nextMatchId: row.next_match_id,
    reports: (reports.results as ReportRow[]).flatMap((report) => {
      const side = sideOf(row, report.team_id);
      return side
        ? [
            {
              side,
              scoreA: report.score_a,
              scoreB: report.score_b,
              proofUrl: postBannerUrl(report.proof_screenshot_url) ?? null,
              reportedAt: report.reported_at,
            },
          ]
        : [];
    }),
    dispute: dispute ? toDispute(dispute, row) : null,
  };
}

export async function captainSides(
  db: D1Database,
  matchId: string,
  userId: string,
) {
  const result = await db
    .prepare(
      `SELECT teams.id AS team_id,
         CASE WHEN teams.id = l.team_a_id THEN 'a' ELSE 'b' END AS side
       FROM match_lobbies l JOIN teams ON teams.id IN (l.team_a_id, l.team_b_id)
       WHERE l.match_id = ? AND teams.captain_id = ?`,
    )
    .bind(matchId, userId)
    .all<{ team_id: string; side: LobbySide }>();
  return result.results;
}

export async function requireCaptain(c: Context<AppEnv>, matchId: string) {
  const sides = await captainSides(c.env.DB, matchId, c.get("account").id);
  if (!sides.length) fail(403, "FORBIDDEN");
  if (sides.length > 1) fail(409, "LOBBY_SAME_CAPTAIN");
  return sides[0];
}

export function verifyStatements(
  db: D1Database,
  lobby: LobbyRow,
  scoreA: number,
  scoreB: number,
  actorId: string,
  stamp: string,
  guard: { sql: string; binds: unknown[] },
) {
  const statements = [
    db
      .prepare(
        `UPDATE match_lobbies SET status = 'verified', score_a = ?, score_b = ?,
           winner_team_id = CASE WHEN ? > ? THEN team_a_id ELSE team_b_id END,
           verified_at = ?, updated_at = ?
         WHERE match_id = ? AND status <> 'verified'
           AND team_a_id IS NOT NULL AND team_b_id IS NOT NULL AND ${guard.sql}`,
      )
      .bind(
        scoreA,
        scoreB,
        scoreA,
        scoreB,
        stamp,
        stamp,
        lobby.match_id,
        ...guard.binds,
      ),
  ];
  if (lobby.next_match_id && lobby.next_slot)
    statements.push(
      db
        .prepare(
          `INSERT INTO match_lobbies (match_id, tournament_id, team_a_id, team_b_id, best_of, created_by)
           SELECT ?1, l.tournament_id,
             CASE WHEN ?2 = 'a' THEN l.winner_team_id END,
             CASE WHEN ?2 = 'b' THEN l.winner_team_id END,
             l.best_of, ?3
           FROM match_lobbies l WHERE l.match_id = ?4 AND l.verified_at = ?5
           ON CONFLICT (match_id) DO UPDATE SET
             team_a_id = CASE WHEN ?2 = 'a' THEN excluded.team_a_id ELSE match_lobbies.team_a_id END,
             team_b_id = CASE WHEN ?2 = 'b' THEN excluded.team_b_id ELSE match_lobbies.team_b_id END,
             updated_at = ?5
           WHERE match_lobbies.status = 'open'`,
        )
        .bind(
          lobby.next_match_id,
          lobby.next_slot,
          actorId,
          lobby.match_id,
          stamp,
        ),
    );
  return statements;
}

async function respond(
  c: Context<AppEnv>,
  matchId: string,
  tournament?: string,
): Promise<Response> {
  const db = c.env.DB;
  const viewer = c.get("account");
  const lobby = await loadLobby(db, matchId);
  const sides = viewer ? await captainSides(db, matchId, viewer.id) : [];
  const tournamentId = lobby?.tournamentId ?? tournament;
  let eligibleTeams: LobbyResponse["eligibleTeams"] = [];
  if (viewer?.isAdmin && tournamentId) {
    const result = await db
      .prepare(
        `SELECT teams.id, teams.name, teams.tag, teams.icon_pixels
         FROM tournament_registrations r JOIN teams ON teams.id = r.team_id
         WHERE r.tournament_id = ? AND r.status = 'checked_in' AND ${visibleTeamSql}
         ORDER BY teams.name_key LIMIT 64`,
      )
      .bind(tournamentId)
      .all<TeamRow>();
    eligibleTeams = result.results.map(toTeam);
  }
  const response: LobbyResponse = {
    lobby,
    viewerSide: sides.length === 1 ? sides[0].side : null,
    eligibleTeams,
  };
  return c.json(response);
}

const lobbyBody = z
  .object({
    tournamentId: z.string().regex(tournamentIdPattern),
    teamAId: z.uuid().nullable(),
    teamBId: z.uuid().nullable(),
    bestOf: z.union([z.literal(1), z.literal(3), z.literal(5)]),
    faceitMatchId: z.string().regex(faceitMatchIdPattern).nullable(),
    nextMatchId: z.string().regex(matchIdPattern).nullable(),
    nextSlot: z.enum(["a", "b"]).nullable(),
  })
  .strict()
  .refine((body) => (body.nextMatchId === null) === (body.nextSlot === null))
  .refine(
    (body) => !body.teamAId || !body.teamBId || body.teamAId !== body.teamBId,
  );

const reportBody = z
  .object({
    scoreA: z.number().int().min(0).max(3),
    scoreB: z.number().int().min(0).max(3),
    proofUrl: proofUrlSchema.optional(),
  })
  .strict();

export const matchLobbyRoutes = new Hono<AppEnv>();

matchLobbyRoutes.get("/matches/:id/lobby", async (c) => {
  const matchId = matchParam(c);
  await throttle(
    c,
    `lobby:read:${c.get("account")?.id ?? requestKey(c)}`,
    120,
    60,
  );
  const tournament = c.req.query("tournament");
  return respond(
    c,
    matchId,
    tournament && tournamentIdPattern.test(tournament) ? tournament : undefined,
  );
});

matchLobbyRoutes.put(
  "/admin/matches/:id/lobby",
  requireAuth,
  requireAdmin,
  csrfGuard,
  async (c) => {
    const matchId = matchParam(c);
    const account = c.get("account");
    await throttle(c, `admin:lobby:${account.id}`, 60, 3600);
    const body = await readJson(c, lobbyBody);
    if (body.nextMatchId === matchId) fail(400, "INVALID_INPUT");
    const teams = [body.teamAId, body.teamBId].filter(
      (id): id is string => id !== null,
    );
    if (teams.length) {
      const checked = await c.env.DB.prepare(
        `SELECT COUNT(*) AS count, COUNT(DISTINCT teams.captain_id) AS captains
         FROM tournament_registrations r JOIN teams ON teams.id = r.team_id
         WHERE r.tournament_id = ? AND r.status = 'checked_in' AND ${visibleTeamSql}
           AND r.team_id IN (${teams.map(() => "?").join(", ")})`,
      )
        .bind(body.tournamentId, ...teams)
        .first<{ count: number; captains: number }>();
      if (checked?.count !== teams.length) fail(409, "TEAM_NOT_CHECKED_IN");
      if (checked.captains !== teams.length) fail(409, "LOBBY_SAME_CAPTAIN");
    }
    const stamp = now();
    const [saved] = await c.env.DB.batch([
      c.env.DB.prepare(
        `INSERT INTO match_lobbies (match_id, tournament_id, team_a_id, team_b_id, best_of,
           faceit_match_id, next_match_id, next_slot, created_by, created_at, updated_at)
         SELECT ?, ?, ?, ?, ?, ?, ?, ?, users.id, ?, ? ${activeSessionSql} AND users.is_admin = 1
         ON CONFLICT (match_id) DO UPDATE SET tournament_id = excluded.tournament_id,
           team_a_id = excluded.team_a_id, team_b_id = excluded.team_b_id,
           best_of = excluded.best_of, faceit_match_id = excluded.faceit_match_id,
           faceit_score_a = CASE WHEN match_lobbies.faceit_match_id IS excluded.faceit_match_id
             THEN match_lobbies.faceit_score_a END,
           faceit_score_b = CASE WHEN match_lobbies.faceit_match_id IS excluded.faceit_match_id
             THEN match_lobbies.faceit_score_b END,
           faceit_state = CASE WHEN match_lobbies.faceit_match_id IS excluded.faceit_match_id
             THEN match_lobbies.faceit_state END,
           faceit_source = CASE WHEN match_lobbies.faceit_match_id IS excluded.faceit_match_id
             THEN match_lobbies.faceit_source END,
           faceit_synced_at = CASE WHEN match_lobbies.faceit_match_id IS excluded.faceit_match_id
             THEN match_lobbies.faceit_synced_at END,
           next_match_id = excluded.next_match_id, next_slot = excluded.next_slot,
           updated_at = excluded.updated_at
         WHERE match_lobbies.status = 'open'`,
      ).bind(
        matchId,
        body.tournamentId,
        body.teamAId,
        body.teamBId,
        body.bestOf,
        body.faceitMatchId,
        body.nextMatchId,
        body.nextSlot,
        stamp,
        stamp,
        account.id,
        c.get("session").token_hash,
      ),
      c.env.DB.prepare(
        `DELETE FROM match_reports WHERE match_id = ? AND EXISTS (
           SELECT 1 FROM match_lobbies WHERE match_id = ? AND updated_at = ? AND status = 'open')`,
      ).bind(matchId, matchId, stamp),
    ]);
    if (saved.meta.changes !== 1) {
      await assertCurrentAdmin(c);
      fail(409, "LOBBY_LOCKED");
    }
    return respond(c, matchId);
  },
);

matchLobbyRoutes.post(
  "/matches/:id/lobby/report",
  requireAuth,
  csrfGuard,
  async (c) => {
    const matchId = matchParam(c);
    const account = c.get("account");
    await throttle(c, `lobby:report:${account.id}`, 30, 3600);
    const body = await readJson(c, reportBody);
    const lobby = await lobbyRow(c.env.DB, matchId);
    if (!lobby) fail(404, "NOT_FOUND");
    if (lobby.status !== "open") fail(409, "LOBBY_LOCKED");
    if (!lobby.team_a_id || !lobby.team_b_id) fail(409, "LOBBY_NOT_READY");
    if (!validSeriesScore(lobby.best_of, body.scoreA, body.scoreB))
      fail(400, "INVALID_SCORE");
    const captain = await requireCaptain(c, matchId);
    const stamp = now();
    const saved = await c.env.DB.prepare(
      `INSERT INTO match_reports (match_id, team_id, reporter_id, score_a, score_b, proof_screenshot_url, reported_at)
       SELECT ?, ?, users.id, ?, ?, ?, ? ${activeSessionSql}
         AND EXISTS (SELECT 1 FROM match_lobbies l JOIN teams ON teams.id = ?
           WHERE l.match_id = ? AND l.status = 'open' AND teams.captain_id = users.id
             AND teams.id IN (l.team_a_id, l.team_b_id))
       ON CONFLICT (match_id, team_id) DO UPDATE SET reporter_id = excluded.reporter_id,
         score_a = excluded.score_a, score_b = excluded.score_b,
         proof_screenshot_url = excluded.proof_screenshot_url, reported_at = excluded.reported_at`,
    )
      .bind(
        matchId,
        captain.team_id,
        body.scoreA,
        body.scoreB,
        body.proofUrl ?? null,
        stamp,
        account.id,
        c.get("session").token_hash,
        captain.team_id,
        matchId,
      )
      .run();
    if (saved.meta.changes !== 1) fail(409, "LOBBY_LOCKED");
    const reports = await c.env.DB.prepare(
      "SELECT score_a, score_b FROM match_reports WHERE match_id = ? AND team_id IN (?, ?)",
    )
      .bind(matchId, lobby.team_a_id, lobby.team_b_id)
      .all<{ score_a: number; score_b: number }>();
    if (reports.results.length === 2) {
      const [first, second] = reports.results;
      if (first.score_a === second.score_a && first.score_b === second.score_b)
        await c.env.DB.batch(
          verifyStatements(
            c.env.DB,
            lobby,
            first.score_a,
            first.score_b,
            account.id,
            stamp,
            {
              sql: `(SELECT COUNT(*) FROM match_reports
                WHERE match_id = ? AND score_a = ? AND score_b = ?) = 2`,
              binds: [matchId, first.score_a, first.score_b],
            },
          ),
        );
      else
        await c.env.DB.batch([
          c.env.DB.prepare(
            "UPDATE match_lobbies SET status = 'disputed', updated_at = ? WHERE match_id = ? AND status = 'open'",
          ).bind(stamp, matchId),
          c.env.DB.prepare(
            `INSERT INTO match_disputes (id, match_id, reason)
             SELECT ?, ?, 'score_mismatch'
             WHERE EXISTS (SELECT 1 FROM match_lobbies WHERE match_id = ? AND status = 'disputed')
             ON CONFLICT DO NOTHING`,
          ).bind(newId(), matchId, matchId),
        ]);
    }
    return respond(c, matchId);
  },
);

matchLobbyRoutes.post(
  "/matches/:id/lobby/sync",
  requireAuth,
  csrfGuard,
  async (c) => {
    const matchId = matchParam(c);
    const account = c.get("account");
    await throttle(c, `lobby:sync:${account.id}`, 20, 600);
    const lobby = await lobbyRow(c.env.DB, matchId);
    if (!lobby) fail(404, "NOT_FOUND");
    if (!account.isAdmin) await requireCaptain(c, matchId);
    if (!lobby.faceit_match_id) fail(409, "LOBBY_NO_FACEIT_MATCH");
    const result = await faceitMatchResult(
      c.env,
      lobby.faceit_match_id,
      lobby.best_of,
      true,
    );
    await c.env.DB.prepare(
      `UPDATE match_lobbies SET faceit_score_a = ?, faceit_score_b = ?, faceit_state = ?,
         faceit_source = ?, faceit_synced_at = ?
       WHERE match_id = ? AND faceit_match_id = ? AND EXISTS (SELECT 1 ${activeSessionSql})`,
    )
      .bind(
        result.data.scoreA,
        result.data.scoreB,
        result.data.state,
        result.source,
        result.fetchedAt,
        matchId,
        lobby.faceit_match_id,
        account.id,
        c.get("session").token_hash,
      )
      .run();
    return respond(c, matchId);
  },
);
