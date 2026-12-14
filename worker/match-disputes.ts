import { Hono } from "hono";
import { z } from "zod";
import {
  validSeriesScore,
  type AdminDisputesResponse,
} from "../shared/checkin";
import {
  activeSessionSql,
  adminActorSql,
  assertCurrentAdmin,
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
  disputeColumns,
  loadLobby,
  lobbyRow,
  matchParam,
  proofUrlSchema,
  requireCaptain,
  toDispute,
  verifyStatements,
  type DisputeRow,
} from "./match-lobby";

const disputeBody = z
  .object({
    reason: z.string().trim().min(3).max(1000),
    proofUrl: proofUrlSchema.optional(),
  })
  .strict();

const resolveBody = z
  .object({
    scoreA: z.number().int().min(0).max(3),
    scoreB: z.number().int().min(0).max(3),
    note: z.string().trim().min(3).max(1000),
  })
  .strict();

export const matchDisputeRoutes = new Hono<AppEnv>();

matchDisputeRoutes.post(
  "/matches/:id/lobby/dispute",
  requireAuth,
  csrfGuard,
  async (c) => {
    const matchId = matchParam(c);
    const account = c.get("account");
    await throttle(c, `lobby:dispute:${account.id}`, 10, 3600);
    const body = await readJson(c, disputeBody);
    const lobby = await lobbyRow(c.env.DB, matchId);
    if (!lobby) fail(404, "NOT_FOUND");
    if (lobby.status === "verified") fail(409, "LOBBY_LOCKED");
    const captain = await requireCaptain(c, matchId);
    const stamp = now();
    const [created] = await c.env.DB.batch([
      c.env.DB.prepare(
        `INSERT INTO match_disputes (id, match_id, team_id, opened_by, reason, proof_screenshot_url, created_at)
         SELECT ?, ?, ?, users.id, ?, ?, ? ${activeSessionSql}
           AND EXISTS (SELECT 1 FROM match_lobbies l JOIN teams ON teams.id = ?
             WHERE l.match_id = ? AND l.status <> 'verified' AND teams.captain_id = users.id
               AND teams.id IN (l.team_a_id, l.team_b_id))
         ON CONFLICT DO NOTHING`,
      ).bind(
        newId(),
        matchId,
        captain.team_id,
        body.reason,
        body.proofUrl ?? null,
        stamp,
        account.id,
        c.get("session").token_hash,
        captain.team_id,
        matchId,
      ),
      c.env.DB.prepare(
        `UPDATE match_lobbies SET status = 'disputed', updated_at = ?
         WHERE match_id = ? AND status = 'open' AND EXISTS (
           SELECT 1 FROM match_disputes WHERE match_id = ? AND created_at = ? AND status = 'open')`,
      ).bind(stamp, matchId, matchId, stamp),
    ]);
    if (created.meta.changes !== 1) fail(409, "DISPUTE_OPEN");
    return c.json({ lobby: await loadLobby(c.env.DB, matchId) }, 201);
  },
);

matchDisputeRoutes.get(
  "/admin/disputes",
  requireAuth,
  requireAdmin,
  async (c) => {
    const account = c.get("account");
    await throttle(c, `admin:disputes:${account.id}`, 60, 60);
    const status = c.req.query("status") === "resolved" ? "resolved" : "open";
    const rows = await c.env.DB.prepare(
      `SELECT ${disputeColumns} FROM match_disputes WHERE status = ?
       ORDER BY created_at DESC, id DESC LIMIT 25`,
    )
      .bind(status)
      .all<DisputeRow>();
    const disputes: AdminDisputesResponse["disputes"] = [];
    for (const row of rows.results) {
      const [lobby, raw] = await Promise.all([
        loadLobby(c.env.DB, row.match_id),
        lobbyRow(c.env.DB, row.match_id),
      ]);
      if (lobby && raw) disputes.push({ ...toDispute(row, raw), lobby });
    }
    const response: AdminDisputesResponse = { disputes };
    return c.json(response);
  },
);

matchDisputeRoutes.post(
  "/admin/disputes/:id/resolve",
  requireAuth,
  requireAdmin,
  csrfGuard,
  async (c) => {
    const parsed = z.uuid().safeParse(c.req.param("id"));
    if (!parsed.success) fail(404, "NOT_FOUND");
    const account = c.get("account");
    await throttle(c, `admin:disputes:write:${account.id}`, 60, 3600);
    const body = await readJson(c, resolveBody);
    const dispute = await c.env.DB.prepare(
      `SELECT ${disputeColumns} FROM match_disputes WHERE id = ?`,
    )
      .bind(parsed.data)
      .first<DisputeRow>();
    if (!dispute) fail(404, "NOT_FOUND");
    if (dispute.status !== "open") fail(409, "DISPUTE_RESOLVED");
    const lobby = await lobbyRow(c.env.DB, dispute.match_id);
    if (!lobby) fail(404, "NOT_FOUND");
    if (!lobby.team_a_id || !lobby.team_b_id) fail(409, "LOBBY_NOT_READY");
    if (!validSeriesScore(lobby.best_of, body.scoreA, body.scoreB))
      fail(400, "INVALID_SCORE");
    const stamp = now();
    const [resolved] = await c.env.DB.batch([
      c.env.DB.prepare(
        `UPDATE match_disputes SET status = 'resolved', resolution_score_a = ?, resolution_score_b = ?,
           resolution_note = ?, resolved_by = ?, resolved_at = ?
         WHERE id = ? AND status = 'open' AND EXISTS (${adminActorSql})`,
      ).bind(
        body.scoreA,
        body.scoreB,
        body.note,
        account.id,
        stamp,
        dispute.id,
        account.id,
        c.get("session").token_hash,
      ),
      ...verifyStatements(
        c.env.DB,
        lobby,
        body.scoreA,
        body.scoreB,
        account.id,
        stamp,
        {
          sql: "EXISTS (SELECT 1 FROM match_disputes WHERE id = ? AND resolved_at = ?)",
          binds: [dispute.id, stamp],
        },
      ),
    ]);
    if (resolved.meta.changes !== 1) {
      await assertCurrentAdmin(c);
      fail(409, "DISPUTE_RESOLVED");
    }
    return c.json({ lobby: await loadLobby(c.env.DB, dispute.match_id) });
  },
);
