import { Hono } from "hono";
import { z } from "zod";
import { newId, readJson, requestKey, throttle, type AppEnv } from "./core";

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
  await db.batch([
    db.prepare(
      "DELETE FROM reports WHERE id IN (SELECT id FROM expired_reports LIMIT 500)",
    ),
    db.prepare(
      "DELETE FROM report_holds WHERE expires_at <= strftime('%Y-%m-%dT%H:%M:%fZ','now')",
    ),
    db.prepare(
      "DELETE FROM faceit_privacy_reservations WHERE sanction_user_id IS NULL AND expires_at <= strftime('%Y-%m-%dT%H:%M:%fZ','now')",
    ),
  ]);
}
