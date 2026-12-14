import { Hono, type Context } from "hono";
import { z } from "zod";
import type {
  AdminAction,
  AdminUser,
  Report,
  ReportEvidence,
} from "../shared/contracts";
import { validReviewMessage } from "../shared/review-message";
import { sanctionHours } from "../shared/moderation";
import { sanctionExpiry } from "./sanctions";
import { reviewNotice } from "../shared/review-notice";
import {
  ADMIN_PAGE_SIZE,
  activeSessionSql,
  adminActorSql,
  adminCursor,
  adminPage,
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

interface AdminUserRow {
  id: string;
  username: string;
  bio: string;
  created_at: string;
  is_admin: number;
  banned_at: string | null;
  banned_until: string | null;
  ban_reason: string | null;
}

interface ReportRow {
  id: string;
  reporter_id: string;
  reporter_username: string;
  reported_user_id: string;
  reported_username: string;
  reason: string;
  status: "open" | "resolved";
  evidence_json: string;
  resolution: string | null;
  created_at: string;
  resolved_at: string | null;
}

interface ActionRow {
  id: number;
  actor_username: string;
  target_username: string | null;
  team_id: string | null;
  team_name: string | null;
  team_tag: string | null;
  team_exists: number;
  action: AdminAction["action"];
  reason: string | null;
  expires_at: string | null;
  created_at: string;
}

interface ReviewRow {
  id: string;
  target_user_id: string;
  meeting_at: string;
  message: string;
}

const idSchema = z.string().uuid();
const reasonSchema = z
  .object({ reason: z.string().trim().min(3).max(1000) })
  .strict();
const banSchema = reasonSchema.extend({
  durationHours: z.literal(sanctionHours).optional(),
});
const unbanSchema = reasonSchema
  .extend({
    expectedBannedAt: z.iso.datetime().optional(),
    expectedBannedUntil: z.iso.datetime().nullable().optional(),
  })
  .refine(
    (body) =>
      (body.expectedBannedAt === undefined) ===
      (body.expectedBannedUntil === undefined),
  );

function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) fail(400, "INVALID_INPUT");
  return result.data;
}

function toUser(row: AdminUserRow): AdminUser {
  return {
    id: row.id,
    username: row.username,
    bio: row.bio,
    createdAt: row.created_at,
    isAdmin: Boolean(row.is_admin),
    bannedAt: row.banned_at,
    bannedUntil: row.banned_until,
    banReason: row.ban_reason,
  };
}

export const adminRouter = new Hono<AppEnv>();

adminRouter.use("/admin/*", requireAuth, requireAdmin);

adminRouter.get("/admin/users", async (c) => {
  const query = parse(z.string().trim().max(100), c.req.query("q") ?? "")
    .normalize("NFKC")
    .toLowerCase();
  const after = adminCursor(c.req.query("cursor"));
  await throttle(c, `admin-read:${c.get("account").id}`, 120, 60);
  const { results } = await c.env.DB.prepare(
    `
    SELECT id, username, bio, created_at, is_admin, current_ban AS banned_at,
      CASE WHEN current_ban IS NOT NULL THEN banned_until END AS banned_until,
      CASE WHEN current_ban IS NOT NULL THEN ban_reason END AS ban_reason FROM user_access
    WHERE deleted_at IS NULL AND (?1 = '' OR instr(username_key, ?1) > 0)
      AND (?2 = '' OR created_at < ?2 OR (created_at = ?2 AND id < ?3))
    ORDER BY created_at DESC, id DESC LIMIT ${ADMIN_PAGE_SIZE + 1}
  `,
  )
    .bind(query, after?.createdAt ?? "", after?.id ?? "")
    .all<AdminUserRow>();
  const page = adminPage(results);
  return c.json({ users: page.rows.map(toUser), nextCursor: page.nextCursor });
});

async function moderate(c: Context<AppEnv>, action: "ban" | "unban") {
  const targetId = parse(idSchema, c.req.param("id"));
  const body =
    action === "ban"
      ? { action, ...(await readJson(c, banSchema)) }
      : { action, ...(await readJson(c, unbanSchema)) };
  const { reason } = body;
  const actorId = c.get("account").id;
  if (actorId === targetId) fail(403, "FORBIDDEN");
  await throttle(c, `admin-write:${actorId}`, 30, 60);
  const timestamp = now();
  const expiresAt =
    body.action === "ban"
      ? sanctionExpiry(timestamp, body.durationHours)
      : null;
  const tokenHash = c.get("session").token_hash;
  const change =
    body.action === "ban"
      ? c.env.DB.prepare(
          `UPDATE users SET banned_at = ?, ban_reason = ?, banned_until = ?
         WHERE id = ? AND is_admin = 0 AND EXISTS (SELECT 1 FROM unbanned_users u WHERE u.id = users.id)
           AND EXISTS (${adminActorSql})`,
        ).bind(timestamp, reason, expiresAt, targetId, actorId, tokenHash)
      : c.env.DB.prepare(
          `UPDATE users SET banned_at = NULL, ban_reason = NULL, banned_until = NULL
         WHERE id = ?1 AND is_admin = 0 AND EXISTS (SELECT 1 FROM banned_users WHERE id = ?1)
           AND (?2 IS NULL OR banned_at = ?2) AND banned_until IS ?3
           AND EXISTS (${adminActorSql})`,
        ).bind(
          targetId,
          body.expectedBannedAt ?? null,
          body.expectedBannedUntil ?? null,
          actorId,
          tokenHash,
        );
  const [result] = await c.env.DB.batch([
    change,
    c.env.DB.prepare(
      `
      INSERT INTO admin_actions(actor_id, target_user_id, action, reason, created_at, expires_at)
      SELECT ?1, ?2, ?3, ?4, ?5, ?6 WHERE changes() > 0
    `,
    ).bind(actorId, targetId, action, reason, timestamp, expiresAt),
    c.env.DB.prepare(
      "DELETE FROM sessions WHERE user_id = ?1 AND changes() > 0",
    ).bind(targetId),
  ]);
  if (!result.meta.changes) {
    await assertCurrentAdmin(c);
    fail(409, "CONFLICT");
  }
  return c.json({});
}

adminRouter.post("/admin/users/:id/ban", csrfGuard, (c) => moderate(c, "ban"));
adminRouter.post("/admin/users/:id/unban", csrfGuard, (c) =>
  moderate(c, "unban"),
);

adminRouter.post("/admin/users/:id/review", csrfGuard, async (c) => {
  const targetId = parse(idSchema, c.req.param("id"));
  const body = await readJson(
    c,
    z
      .object({
        requestId: z.uuid().transform((value) => value.toLowerCase()),
        meetingAt: z
          .union([z.iso.datetime(), z.iso.datetime({ precision: -1 })])
          .transform((value) => new Date(value).toISOString()),
        message: z.string().refine(validReviewMessage),
      })
      .strict(),
  );
  const actorId = c.get("account").id;
  if (actorId === targetId) fail(403, "FORBIDDEN");
  await throttle(c, `admin-write:${actorId}`, 30, 60);
  const db = c.env.DB;
  const target = await db
    .prepare(
      "SELECT username, language, locale, is_admin FROM unbanned_users WHERE id = ?",
    )
    .bind(targetId)
    .first<{
      username: string;
      language: "en" | "pl";
      locale: string;
      is_admin: number;
    }>();
  const timestamp = now();
  const reviewId = newId();
  const notice = target
    ? reviewNotice(target, body.meetingAt, body.message)
    : "";
  const [low, high] = [actorId, targetId].sort();
  const [, , , , savedRequest] = await db.batch([
    db
      .prepare(
        `INSERT INTO player_reviews (id, actor_id, target_user_id, meeting_at, message, created_at, request_id)
       SELECT ?, ?, target.id, ?, ?, ?, ? FROM unbanned_users AS target
       WHERE target.id = ? AND target.username = ?
         AND target.is_admin = 0
         AND EXISTS (SELECT 1 ${activeSessionSql} AND users.is_admin = 1)
         AND NOT EXISTS (
           SELECT 1 FROM blocks
           WHERE (blocker_id = ? AND blocked_id = target.id)
              OR (blocker_id = target.id AND blocked_id = ?)
         )
       ON CONFLICT(actor_id, request_id) DO NOTHING`,
      )
      .bind(
        reviewId,
        actorId,
        body.meetingAt,
        body.message,
        timestamp,
        body.requestId,
        targetId,
        target?.username ?? null,
        actorId,
        c.get("session").token_hash,
        actorId,
        actorId,
      ),
    db
      .prepare(
        `INSERT INTO conversations(id, user_low, user_high)
       SELECT ?, ?, ? FROM player_reviews WHERE id = ?
       ON CONFLICT(user_low, user_high) DO NOTHING`,
      )
      .bind(newId(), low, high, reviewId),
    db
      .prepare(
        `INSERT INTO messages(conversation_id, sender_id, body, client_id)
       SELECT (SELECT id FROM conversations WHERE user_low = ? AND user_high = ?), actor_id, ?, ?
       FROM player_reviews WHERE id = ?`,
      )
      .bind(low, high, notice, `review:${reviewId}`, reviewId),
    db
      .prepare(
        `INSERT INTO admin_actions(actor_id, target_user_id, action, reason, created_at)
       SELECT actor_id, target_user_id, 'review_notice', ?, created_at
       FROM player_reviews WHERE id = ?`,
      )
      .bind([...notice].slice(0, 1000).join(""), reviewId),
    db
      .prepare(
        `SELECT id, target_user_id, meeting_at, message FROM player_reviews
       WHERE actor_id = ? AND request_id = ?
         AND EXISTS (SELECT 1 ${activeSessionSql} AND users.is_admin = 1)`,
      )
      .bind(actorId, body.requestId, actorId, c.get("session").token_hash),
  ]);
  const saved = savedRequest.results[0] as ReviewRow | undefined;
  if (!saved) {
    if (!target || target.is_admin) fail(404, "NOT_FOUND");
    fail(403, "UNAVAILABLE");
  }
  if (
    saved.target_user_id !== targetId ||
    saved.meeting_at !== body.meetingAt ||
    saved.message !== body.message
  )
    fail(409, "CONFLICT");
  return c.json({ ok: true, reviewId: saved.id });
});

adminRouter.get("/admin/reports", async (c) => {
  const status = parse(
    z.enum(["open", "resolved"]),
    c.req.query("status") ?? "open",
  );
  const after = adminCursor(c.req.query("cursor"));
  await throttle(c, `admin-read:${c.get("account").id}`, 120, 60);
  const { results } = await c.env.DB.prepare(
    `
    SELECT r.id, r.reporter_id, reporter.username AS reporter_username, r.reported_user_id,
      reported.username AS reported_username, r.reason, r.status, r.evidence_json,
      r.resolution, r.created_at, r.resolved_at
    FROM reports r
    JOIN retained_player_names reporter ON reporter.id = r.reporter_id
    JOIN retained_player_names reported ON reported.id = r.reported_user_id
    WHERE r.status = ?1 AND NOT EXISTS (SELECT 1 FROM expired_reports e WHERE e.id = r.id)
      AND (?2 = '' OR r.created_at < ?2 OR (r.created_at = ?2 AND r.id < ?3))
    ORDER BY r.created_at DESC, r.id DESC LIMIT ${ADMIN_PAGE_SIZE + 1}
  `,
  )
    .bind(status, after?.createdAt ?? "", after?.id ?? "")
    .all<ReportRow>();
  const page = adminPage(results);
  const reports: Report[] = page.rows.map((row) => ({
    id: row.id,
    reporterId: row.reporter_id,
    reporterUsername: row.reporter_username,
    reportedUserId: row.reported_user_id,
    reportedUsername: row.reported_username,
    reason: row.reason,
    status: row.status,
    evidence: JSON.parse(row.evidence_json) as ReportEvidence[],
    resolution: row.resolution,
    createdAt: row.created_at,
    resolvedAt: row.resolved_at,
  }));
  return c.json({ reports, nextCursor: page.nextCursor });
});

adminRouter.post("/admin/reports/:id/resolve", csrfGuard, async (c) => {
  const reportId = parse(idSchema, c.req.param("id"));
  const { reason } = await readJson(c, reasonSchema);
  const actorId = c.get("account").id;
  const timestamp = now();
  await throttle(c, `admin-write:${actorId}`, 30, 60);
  const [result] = await c.env.DB.batch([
    c.env.DB.prepare(
      `
      UPDATE reports SET status = 'resolved', resolution = ?1, resolved_by = ?2, resolved_at = ?3
      WHERE id = ?4 AND status = 'open'
        AND EXISTS (${adminActorSql})
    `,
    ).bind(
      reason,
      actorId,
      timestamp,
      reportId,
      actorId,
      c.get("session").token_hash,
    ),
    c.env.DB.prepare(
      `
      INSERT INTO admin_actions(actor_id, target_user_id, report_id, action, reason, created_at)
      SELECT ?1, reported_user_id, id, 'resolve_report', ?2, ?3 FROM reports
      WHERE id = ?4 AND changes() > 0
    `,
    ).bind(actorId, reason, timestamp, reportId),
  ]);
  if (!result.meta.changes) {
    await assertCurrentAdmin(c);
    fail(409, "CONFLICT");
  }
  return c.json({});
});

adminRouter.get("/admin/actions", async (c) => {
  const after = c.req.query("cursor")
    ? parse(
        z.coerce.number().int().positive().max(Number.MAX_SAFE_INTEGER),
        c.req.query("cursor"),
      )
    : 0;
  await throttle(c, `admin-read:${c.get("account").id}`, 120, 60);
  const { results } = await c.env.DB.prepare(
    `
    SELECT a.id, actor.username AS actor_username, target.username AS target_username,
      a.team_id, a.team_name, a.team_tag, teams.id IS NOT NULL AS team_exists, a.action, a.reason, a.created_at, a.expires_at
    FROM admin_actions a
    JOIN retained_player_names actor ON actor.id = a.actor_id
    LEFT JOIN retained_player_names target ON target.id = a.target_user_id
    LEFT JOIN teams ON teams.id = a.team_id
    WHERE (?1 = 0 OR a.id < ?1) AND NOT EXISTS (SELECT 1 FROM expired_reports e WHERE e.id = a.report_id)
    ORDER BY a.id DESC LIMIT ${ADMIN_PAGE_SIZE + 1}
  `,
  )
    .bind(after)
    .all<ActionRow>();
  const rows = results.slice(0, ADMIN_PAGE_SIZE);
  const actions: AdminAction[] = rows.map((row) => ({
    id: row.id,
    actorUsername: row.actor_username,
    targetUsername: row.target_username,
    team:
      row.team_id && row.team_name && row.team_tag
        ? {
            id: row.team_id,
            name: row.team_name,
            tag: row.team_tag,
            exists: Boolean(row.team_exists),
          }
        : null,
    action: row.action,
    reason: row.reason,
    expiresAt: row.expires_at,
    createdAt: row.created_at,
  }));
  return c.json({
    actions,
    nextCursor:
      results.length > ADMIN_PAGE_SIZE ? String(rows.at(-1)!.id) : null,
  });
});
