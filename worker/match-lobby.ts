import { Hono, type Context } from "hono";
import { z } from "zod";
import {
  faceitMatchIdPattern,
  matchIdPattern,
  roundSize,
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
  match_id: string;
  reporter_id: string | null;
  team_id: string;
  score_a: number;
  score_b: number;
  proof_screenshot_url: string | null;
  reported_at: string;
}

export interface DisputeRow {
  id: string;
  match_id: string;
  opened_by: string | null;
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

export const disputeColumns = `id, match_id, team_id, opened_by, reason, proof_screenshot_url, status,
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

function toDispute(
  row: DisputeRow,
  lobby: LobbyRow,
  admin: boolean,
): LobbyDispute {
  return {
    id: row.id,
    side: sideOf(lobby, row.team_id),
    reason: row.reason,
    proofUrl: postBannerUrl(row.proof_screenshot_url) ?? null,
    status: row.status,
    resolutionScoreA: row.resolution_score_a,
    resolutionScoreB: row.resolution_score_b,
    resolutionNote: admin ? row.resolution_note : null,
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

interface LobbyTeamRow extends TeamRow {
  visible: number;
  captain_id: string | null;
}

interface Viewer {
  id: string;
  is_admin: number;
}

interface LobbyViewRow extends LobbyRow {
  event_status: LobbyResponse["eventStatus"];
}

export async function loadLobbyViews(
  c: Context<AppEnv>,
  target: string | DisputeRow[],
) {
  const views = new Map<
    string,
    { lobby: MatchLobby; viewerSide: LobbySide | null }
  >();
  const queue = Array.isArray(target) ? target : null;
  const matchIds =
    typeof target === "string" ? [target] : target.map((row) => row.match_id);
  if (!matchIds.length) return views;
  const db = c.env.DB;
  const ids = matchIds.map(() => "?").join(", ");
  const statements = [
    db
      .prepare(
        `SELECT l.*, e.status AS event_status FROM match_lobbies l
       JOIN lineup_events e ON e.id = l.tournament_id WHERE l.match_id IN (${ids})`,
      )
      .bind(...matchIds),
    db
      .prepare(
        `SELECT DISTINCT teams.id, teams.name, teams.tag, teams.icon_pixels, teams.captain_id,
           ${visibleTeamSql} AS visible FROM teams
         JOIN match_lobbies l ON teams.id IN (l.team_a_id, l.team_b_id)
         WHERE l.match_id IN (${ids})`,
      )
      .bind(...matchIds),
  ];
  const viewer = c.get("account");
  if (viewer) {
    statements.push(
      db
        .prepare(`SELECT users.id, users.is_admin ${activeSessionSql}`)
        .bind(viewer.id, c.get("session").token_hash),
      db
        .prepare(
          `SELECT match_id, team_id, reporter_id, score_a, score_b, proof_screenshot_url, reported_at
         FROM match_reports WHERE match_id IN (${ids})`,
        )
        .bind(...matchIds),
    );
    if (!queue)
      statements.push(
        db
          .prepare(
            `SELECT ${disputeColumns} FROM match_disputes WHERE match_id = ?
         ORDER BY created_at DESC, id DESC LIMIT 1`,
          )
          .bind(matchIds[0]),
      );
  }
  const [lobbies, teams, actors, reports, disputes] = await db.batch<
    LobbyViewRow | LobbyTeamRow | ReportRow | Viewer | DisputeRow
  >(statements);
  const actor = actors?.results[0] as Viewer | undefined;
  const admin = actor?.is_admin === 1;
  if (queue && !admin) fail(403, "FORBIDDEN");
  const byId = new Map(
    (teams.results as LobbyTeamRow[])
      .filter((team) => admin || team.visible)
      .map((team) => [team.id, team]),
  );
  const evidence = queue ?? ((disputes?.results ?? []) as DisputeRow[]);
  const submitted = (reports?.results ?? []) as ReportRow[];
  for (const row of lobbies.results as LobbyViewRow[]) {
    const teamA = byId.get(row.team_a_id ?? "");
    const teamB = byId.get(row.team_b_id ?? "");
    const captain = row.event_status === "active" ? actor?.id : null;
    const viewerSide =
      captain && teamA?.captain_id === captain
        ? "a"
        : captain && teamB?.captain_id === captain
          ? "b"
          : null;
    const lobby = toLobby(
      row,
      teamA,
      teamB,
      submitted.filter((report) => report.match_id === row.match_id),
      evidence.find((item) => item.match_id === row.match_id),
      admin,
      viewerSide ? actor?.id : undefined,
    );
    views.set(row.match_id, { lobby, viewerSide });
  }
  return views;
}

export async function loadLobby(c: Context<AppEnv>, matchId: string) {
  return (await loadLobbyViews(c, matchId)).get(matchId)?.lobby ?? null;
}

function toLobby(
  row: LobbyRow,
  teamA: TeamRow | undefined,
  teamB: TeamRow | undefined,
  reports: ReportRow[],
  dispute: DisputeRow | undefined,
  admin: boolean,
  captainId: string | undefined,
): MatchLobby {
  const participant = admin || Boolean(captainId);
  const automated =
    dispute?.reason === "score_mismatch" &&
    !dispute.team_id &&
    !dispute.proof_screenshot_url;
  const live = row.faceit_source === "live";
  return {
    matchId: row.match_id,
    tournamentId: row.tournament_id,
    teamA: teamA ? toTeam(teamA) : null,
    teamB: teamB ? toTeam(teamB) : null,
    bestOf: row.best_of,
    status: row.status,
    scoreA: row.score_a,
    scoreB: row.score_b,
    winner:
      row.status === "verified" && row.score_a !== null && row.score_b !== null
        ? row.score_a > row.score_b
          ? "a"
          : "b"
        : null,
    verifiedAt: row.verified_at,
    faceit:
      participant && row.faceit_match_id
        ? {
            matchId: row.faceit_match_id,
            scoreA: live ? row.faceit_score_a : null,
            scoreB: live ? row.faceit_score_b : null,
            state: live ? row.faceit_state : null,
            source: live ? "live" : null,
            syncedAt: live ? row.faceit_synced_at : null,
          }
        : null,
    nextMatchId: row.next_match_id,
    reports: participant
      ? reports.flatMap((report) => {
          const side = sideOf(row, report.team_id);
          return side
            ? [
                {
                  side,
                  scoreA: report.score_a,
                  scoreB: report.score_b,
                  proofUrl:
                    admin || report.reporter_id === captainId
                      ? (postBannerUrl(report.proof_screenshot_url) ?? null)
                      : null,
                  reportedAt: report.reported_at,
                },
              ]
            : [];
        })
      : [],
    dispute:
      dispute &&
      (admin || (captainId && (automated || dispute.opened_by === captainId)))
        ? toDispute(dispute, row, admin)
        : null,
  };
}

async function captainSides(db: D1Database, matchId: string, userId: string) {
  const result = await db
    .prepare(
      `SELECT teams.id AS team_id,
         CASE WHEN teams.id = l.team_a_id THEN 'a' ELSE 'b' END AS side
       FROM match_lobbies l JOIN teams ON teams.id IN (l.team_a_id, l.team_b_id)
       JOIN lineup_events e ON e.id = l.tournament_id AND e.status = 'active'
       JOIN eligible_lineup_teams t ON t.id = teams.id AND t.game = e.game
       JOIN lineup_entries p ON p.team_id = teams.id AND p.event_id = e.id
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

interface Draw {
  game: string;
  slots: number;
  format: NonNullable<LobbyResponse["format"]>;
}

function bracketPath(tournament: string, matchId: string, draw: Draw) {
  const match = /^([a-z0-9-]+)~r([1-9]\d?)~m([1-9]\d?)$/.exec(matchId);
  if (!match || match[1] !== tournament) fail(400, "INVALID_INPUT");
  const round = Number(match[2]);
  const position = Number(match[3]);
  const path = [matchId];
  if (draw.format === "round_robin") {
    if (
      round > draw.slots + (draw.slots % 2) - 1 ||
      position > Math.floor(draw.slots / 2)
    )
      fail(400, "INVALID_INPUT");
  } else {
    if (position > roundSize(draw.slots, round)) fail(400, "INVALID_INPUT");
    for (let r = round + 1; roundSize(draw.slots, r); r++) {
      path.push(
        `${tournament}~r${r}~m${Math.ceil(position / 2 ** (r - round))}`,
      );
    }
  }
  return path.map((id, i) => ({
    id,
    next: path[i + 1] ?? null,
    slot: path[i + 1] ? (Math.ceil(position / 2 ** i) % 2 ? "a" : "b") : null,
  }));
}

export async function resultBatch(
  db: D1Database,
  statements: D1PreparedStatement[],
) {
  try {
    return await db.batch(statements);
  } catch (error) {
    if (
      error instanceof Error &&
      /Unavailable bracket slot|Lobby cannot be verified|Invalid lineup result/.test(
        error.message,
      )
    )
      fail(409, "LOBBY_LOCKED");
    throw error;
  }
}

async function respond(
  c: Context<AppEnv>,
  matchId: string,
  tournament?: string,
): Promise<Response> {
  const db = c.env.DB;
  const viewer = c.get("account");
  const view = (await loadLobbyViews(c, matchId)).get(matchId);
  const lobby = view?.lobby ?? null;
  const tournamentId = lobby?.tournamentId ?? tournament;
  const event = tournamentId
    ? await db
        .prepare(
          `SELECT c.slots, c.game, c.format, COALESCE(e.status, 'active') AS eventStatus
           FROM tournament_checkins c LEFT JOIN lineup_events e ON e.id = c.tournament_id
           WHERE c.tournament_id = ?`,
        )
        .bind(tournamentId)
        .first<
          Pick<LobbyResponse, "game" | "format" | "slots" | "eventStatus">
        >()
    : null;
  let eligibleTeams: LobbyResponse["eligibleTeams"] = [];
  if (viewer?.isAdmin && tournamentId && event?.eventStatus === "active") {
    const result = await db
      .prepare(
        `SELECT teams.id, teams.name, teams.tag, teams.icon_pixels
         FROM lineup_entries p JOIN teams ON teams.id = p.team_id
         JOIN lineup_events e ON e.id = p.event_id AND e.status = 'active'
         JOIN eligible_lineup_teams t ON t.id = teams.id AND t.game = e.game
         WHERE p.event_id = ?
         ORDER BY teams.name_key LIMIT 64`,
      )
      .bind(tournamentId)
      .all<TeamRow>();
    eligibleTeams = result.results.map(toTeam);
  }
  const response: LobbyResponse = {
    lobby,
    game: event?.game ?? null,
    format: event?.format ?? null,
    slots: event?.slots ?? null,
    eventStatus: event?.eventStatus ?? null,
    viewerSide: view?.viewerSide ?? null,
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
    const db = c.env.DB;
    const draw = await db
      .prepare(
        `SELECT c.slots, c.format, c.game FROM tournament_checkins c JOIN lineup_events e ON e.id = c.tournament_id
       WHERE c.tournament_id = ? AND c.finalized_at IS NOT NULL AND e.status = 'active'`,
      )
      .bind(body.tournamentId)
      .first<Draw>();
    if (!draw) fail(409, "TEAM_NOT_CHECKED_IN");
    if (body.faceitMatchId && draw.game !== "cs2") fail(400, "INVALID_INPUT");
    const [current, ...later] = bracketPath(body.tournamentId, matchId, draw);
    if (
      body.nextMatchId &&
      (body.nextMatchId !== current.next || body.nextSlot !== current.slot)
    )
      fail(400, "INVALID_INPUT");
    const count = Number(!!body.teamAId) + Number(!!body.teamBId);
    const path = JSON.stringify([current, ...later]);
    const stamp = now();
    const [saved] = await db.batch([
      db
        .prepare(
          `INSERT INTO match_lobbies (match_id, tournament_id, team_a_id, team_b_id, best_of,
           faceit_match_id, next_match_id, next_slot, created_by, created_at, updated_at)
         SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, users.id, ?9, ?9 ${activeSessionSql} AND users.is_admin = 1
           AND EXISTS (SELECT 1 FROM lineup_events WHERE id = ?2 AND status = 'active')
           AND (SELECT COUNT(DISTINCT teams.captain_id) FROM lineup_entries le
             JOIN eligible_lineup_teams t ON t.id = le.team_id JOIN teams ON teams.id = t.id
             WHERE le.event_id = ?2 AND le.team_id IN (?3, ?4)) = ?12
           AND NOT EXISTS (SELECT 1 FROM match_lobbies feeder
             WHERE feeder.next_match_id = ?1
               AND feeder.winner_team_id IS NOT CASE feeder.next_slot WHEN 'a' THEN ?3 ELSE ?4 END)
           AND NOT EXISTS (SELECT 1 FROM json_each(?13) step
             JOIN match_lobbies dest ON dest.match_id = json_extract(step.value, '$.next')
             WHERE dest.tournament_id <> ?2 OR dest.status <> 'open'
               OR CASE json_extract(step.value, '$.slot')
                 WHEN 'a' THEN dest.team_a_id ELSE dest.team_b_id END IS NOT NULL)
           AND NOT EXISTS (SELECT 1 FROM match_lobbies other WHERE other.tournament_id = ?2
             AND other.match_id <> ?1 AND (other.match_id GLOB ?14 OR ?15 = 'single_elimination')
             AND ((other.team_a_id IN (?3,?4) AND other.winner_team_id IS NOT other.team_a_id)
               OR (other.team_b_id IN (?3,?4) AND other.winner_team_id IS NOT other.team_b_id)
               OR (other.match_id GLOB ?14 AND other.winner_team_id IN (?3,?4))))
         ON CONFLICT (match_id) DO UPDATE SET
           team_a_id = excluded.team_a_id, team_b_id = excluded.team_b_id,
           best_of = excluded.best_of, faceit_match_id = excluded.faceit_match_id,
           faceit_score_a = NULL, faceit_score_b = NULL, faceit_state = NULL,
           faceit_source = NULL, faceit_synced_at = NULL, updated_at = excluded.updated_at
         WHERE match_lobbies.status = 'open' AND match_lobbies.tournament_id = excluded.tournament_id RETURNING match_id`,
        )
        .bind(
          matchId,
          body.tournamentId,
          body.teamAId,
          body.teamBId,
          body.bestOf,
          body.faceitMatchId,
          current.next,
          current.slot,
          stamp,
          account.id,
          c.get("session").token_hash,
          count,
          path,
          matchId.split("~m")[0] + "~m*",
          draw.format,
        ),
      db
        .prepare(
          `INSERT INTO match_lobbies (match_id, tournament_id, best_of, next_match_id, next_slot, created_by)
         SELECT json_extract(value, '$.id'), ?, ?, json_extract(value, '$.next'),
           json_extract(value, '$.slot'), ? FROM json_each(?) WHERE key > 0 AND changes() = 1
         ON CONFLICT (match_id) DO NOTHING`,
        )
        .bind(body.tournamentId, body.bestOf, account.id, path),
    ]);
    if (!saved.results.length) {
      await assertCurrentAdmin(c);
      const existing = await lobbyRow(db, matchId);
      if (existing && existing.status !== "open") fail(409, "LOBBY_LOCKED");
      fail(409, "TEAM_NOT_CHECKED_IN");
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
    const db = c.env.DB;
    const [saved] = await resultBatch(db, [
      db
        .prepare(
          `INSERT INTO match_reports (match_id, team_id, reporter_id, score_a, score_b, proof_screenshot_url, reported_at)
         SELECT ?1, ?2, users.id, ?3, ?4, ?5, ?6 ${activeSessionSql}
           AND EXISTS (SELECT 1 FROM match_lobbies l JOIN teams ON teams.id = ?2
             JOIN lineup_events e ON e.id = l.tournament_id
             WHERE l.match_id = ?1 AND l.status = 'open' AND teams.captain_id = users.id
               AND teams.id IN (l.team_a_id, l.team_b_id) AND e.status = 'active'
               AND l.team_a_id = ?9 AND l.team_b_id = ?10 AND l.best_of = ?11
               AND (SELECT COUNT(*) FROM eligible_lineup_teams WHERE id IN (?9, ?10)) = 2)
           AND NOT EXISTS (SELECT 1 FROM match_disputes WHERE match_id = ?1 AND status = 'open')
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
          lobby.team_a_id,
          lobby.team_b_id,
          lobby.best_of,
        ),
      db
        .prepare(
          `UPDATE match_lobbies SET
           status = CASE WHEN agreed THEN 'verified' ELSE 'disputed' END,
           score_a = CASE WHEN agreed THEN ?2 END, score_b = CASE WHEN agreed THEN ?3 END,
           winner_team_id = CASE WHEN agreed THEN IIF(?2 > ?3, team_a_id, team_b_id) END,
           verified_at = CASE WHEN agreed THEN ?4 END, updated_at = ?4
         FROM (SELECT score_a = ?2 AND score_b = ?3 AS agreed FROM match_reports
           WHERE match_id = ?1 AND team_id = ?5) opponent
         WHERE match_id = ?1 AND status = 'open' AND changes() = 1
           AND NOT EXISTS (SELECT 1 FROM match_disputes WHERE match_id = ?1 AND status = 'open')`,
        )
        .bind(
          matchId,
          body.scoreA,
          body.scoreB,
          stamp,
          captain.team_id === lobby.team_a_id
            ? lobby.team_b_id
            : lobby.team_a_id,
        ),
      db
        .prepare(
          `INSERT INTO match_disputes (id, match_id, reason)
         SELECT ?, match_id, 'score_mismatch' FROM match_lobbies
         WHERE match_id = ? AND status = 'disputed' AND changes() = 1`,
        )
        .bind(newId(), matchId),
    ]);
    if (saved.meta.changes !== 1) fail(409, "LOBBY_LOCKED");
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
    const lobby = await c.env.DB.prepare(
      `SELECT l.* FROM match_lobbies l JOIN lineup_events e ON e.id = l.tournament_id
       WHERE l.match_id = ? AND e.status = 'active' AND e.game = 'cs2'`,
    )
      .bind(matchId)
      .first<LobbyRow>();
    if (!lobby) fail(404, "NOT_FOUND");
    if (!account.isAdmin) await requireCaptain(c, matchId);
    if (!lobby.faceit_match_id) fail(409, "LOBBY_NO_FACEIT_MATCH");
    const result = await faceitMatchResult(
      c.env,
      lobby.faceit_match_id,
      lobby.best_of,
    );
    const updated = await c.env.DB.prepare(
      `UPDATE match_lobbies SET faceit_score_a = ?, faceit_score_b = ?, faceit_state = ?,
         faceit_source = ?, faceit_synced_at = ?
       WHERE match_id = ? AND faceit_match_id = ? AND best_of = ?
         AND team_a_id IS ? AND team_b_id IS ?
         AND EXISTS (SELECT 1 FROM lineup_events WHERE id = match_lobbies.tournament_id AND status = 'active')
         AND EXISTS (SELECT 1 ${activeSessionSql}
           AND (users.is_admin = 1 OR EXISTS (
             SELECT 1 FROM teams JOIN eligible_lineup_teams t ON t.id = teams.id
             WHERE teams.id IN (match_lobbies.team_a_id, match_lobbies.team_b_id)
               AND teams.captain_id = users.id)))`,
    )
      .bind(
        result.data.scoreA,
        result.data.scoreB,
        result.data.state,
        result.source,
        result.fetchedAt,
        matchId,
        lobby.faceit_match_id,
        lobby.best_of,
        lobby.team_a_id,
        lobby.team_b_id,
        account.id,
        c.get("session").token_hash,
      )
      .run();
    if (!updated.meta.changes) fail(409, "LOBBY_LOCKED");
    return respond(c, matchId);
  },
);
