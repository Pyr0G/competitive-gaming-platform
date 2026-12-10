import { Hono } from "hono";
import { z } from "zod";
import {
  activeSessionSql,
  clearSessionCookie,
  csrfGuard,
  fail,
  readJson,
  requireAuth,
  throttle,
  type AppEnv,
} from "./core";
import { verifyPassword } from "./passwords";

export const privacyDeletionRoutes = new Hono<AppEnv>();

privacyDeletionRoutes.post(
  "/account/privacy/delete",
  requireAuth,
  csrfGuard,
  async (c) => {
    const owner = c.get("account").id;
    const session = c.get("session").token_hash;
    const { currentPassword } = await readJson(
      c,
      z
        .object({
          currentPassword: z.string().min(1).max(1024),
          confirm: z.literal(true),
        })
        .strict(),
    );
    await throttle(c, `privacy:delete:${owner}`, 5, 3600);
    const hash = await c.env.DB.prepare(
      `SELECT password_hash ${activeSessionSql}`,
    )
      .bind(owner, session)
      .first<string>("password_hash");
    if (!hash) fail(401, "UNAUTHENTICATED");
    if (!(await verifyPassword(c, currentPassword, hash)))
      fail(401, "INVALID_CREDENTIALS");
    const erased = await c.env.DB.prepare(
      `UPDATE users SET deleted_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
       WHERE id = ? AND password_hash = ? AND EXISTS (SELECT 1 ${activeSessionSql}) RETURNING id`,
    )
      .bind(owner, hash, owner, session)
      .first<string>("id");
    if (!erased) fail(401, "UNAUTHENTICATED");
    clearSessionCookie(c);
    return c.body(null, 204);
  },
);
