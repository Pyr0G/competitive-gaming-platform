import { Hono } from "hono";
import { z } from "zod";
import { newId, readJson, requestKey, throttle, type AppEnv } from "./core";
import { scrubErasedChatBatch } from "./privacy-erasure";
import { purgeExpiredAccountTombstones } from "./privacy-tombstones";

export const privacyContactRouter = new Hono<AppEnv>();

privacyContactRouter.post("/privacy/requests", async (c) => {
  const { kind, replyEmail } = await readJson(
    c,
    z
      .object({
        kind: z.enum(["export", "deletion", "access"]),
        replyEmail: z.email().max(254),
      })
      .strict(),
  );
  await throttle(c, `privacy-contact:${requestKey(c)}`, 5, 3600);
  await throttle(c, "privacy-contact:service", 120, 3600);
  await c.env.DB.prepare(
    `INSERT INTO privacy_requests(id, kind, reply_email) VALUES (?, ?, ?)
     ON CONFLICT(reply_email, kind) DO NOTHING`,
  )
    .bind(newId(), kind, replyEmail)
    .run();
  return c.json({ ok: true }, 202);
});

export async function purgeExpiredPrivacyData(db: D1Database) {
  const batchSize = 500;
  let pending = [
    db
      .prepare(
        `DELETE FROM steam_link_requests WHERE user_id IN (
        SELECT user_id FROM steam_link_requests WHERE expires_at <= strftime('%Y-%m-%dT%H:%M:%fZ','now') LIMIT ?
      )`,
      )
      .bind(batchSize),
    db
      .prepare(
        "DELETE FROM reports WHERE id IN (SELECT id FROM expired_reports LIMIT ?)",
      )
      .bind(batchSize),
    db
      .prepare(
        `DELETE FROM report_holds WHERE report_id IN (
        SELECT report_id FROM report_holds WHERE expires_at <= strftime('%Y-%m-%dT%H:%M:%fZ','now') LIMIT ?
      )`,
      )
      .bind(batchSize),
    db
      .prepare(
        `UPDATE faceit_privacy_reservations SET sanction_user_id = NULL, sanction_until = NULL
        WHERE player_id IN (SELECT player_id FROM faceit_privacy_reservations
          WHERE sanction_until <= strftime('%Y-%m-%dT%H:%M:%fZ','now') LIMIT ?)`,
      )
      .bind(batchSize),
    db
      .prepare(
        `DELETE FROM faceit_privacy_reservations WHERE player_id IN (
        SELECT player_id FROM faceit_privacy_reservations
        WHERE sanction_user_id IS NULL AND expires_at <= strftime('%Y-%m-%dT%H:%M:%fZ','now') LIMIT ?
      )`,
      )
      .bind(batchSize),
  ];
  for (let pass = 0; pending.length && pass < 4; pass++) {
    const results = await db.batch(pending);
    pending = pending.filter(
      (_, index) => results[index].meta.changes >= batchSize,
    );
  }
  await scrubErasedChatBatch(db);
  await purgeExpiredAccountTombstones(db);
}
