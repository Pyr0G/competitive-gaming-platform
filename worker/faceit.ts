import { Hono, type Context } from "hono";
import { z } from "zod";
import {
  activeSessionSql,
  csrfGuard,
  fail,
  newId,
  readJson,
  requireAuth,
  runtimeSettings,
  sha256,
  throttle,
} from "./core";
import type { AppEnv } from "./core";
import { readFaceit, refreshOwnFaceit } from "./faceit-cache";
import {
  faceitConfigured,
  matchesIssuer,
  startAuthorization,
  verifiedPlayerId,
} from "./faceit-provider";
import { verifyPassword } from "./passwords";

export { faceitConfigured, readFaceit };
export { readOwnFaceit } from "./faceit-cache";
export const faceitRouter = new Hono<AppEnv>();

const callbackPath = "/account/faceit/callback";
const currentTime = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')";
const validSession = `EXISTS (SELECT 1 ${activeSessionSql})`;
const validRequest = `FROM faceit_link_requests WHERE state_hash = ? AND session_hash = ?
  AND consumed = 1 AND expires_at > ${currentTime} AND ${validSession}`;

function callbackUri(c: Context<AppEnv>) {
  return `${runtimeSettings(c).origin}/api${callbackPath}`;
}

faceitRouter.post("/account/faceit/link", requireAuth, csrfGuard, async (c) => {
  if (!faceitConfigured(c.env)) fail(503, "FACEIT_UNAVAILABLE");
  const { id } = c.get("account");
  const { token_hash } = c.get("session");
  await throttle(c, `faceit:link:${id}`, 10, 600);
  const { authorizationUrl, state, verifier } = startAuthorization(
    c.env.FACEIT_CLIENT_ID!,
    callbackUri(c),
  );
  const [session, , request] = await c.env.DB.batch([
    c.env.DB.prepare(`SELECT 1 ${activeSessionSql}`).bind(id, token_hash),
    c.env.DB.prepare(`DELETE FROM faceit_link_requests WHERE user_id IN
      (SELECT user_id FROM faceit_link_requests WHERE expires_at <= ${currentTime} LIMIT 50)`),
    c.env.DB.prepare(
      `INSERT INTO faceit_link_requests (user_id, session_hash, state_hash, verifier, expires_at)
       SELECT ?, ?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ','now','+10 minutes') WHERE ${validSession}
       AND NOT EXISTS (SELECT 1 FROM faceit_links WHERE user_id = ? AND unlinked_at IS NULL)
       ON CONFLICT(user_id) DO UPDATE SET session_hash = excluded.session_hash, state_hash = excluded.state_hash,
       verifier = excluded.verifier, expires_at = excluded.expires_at, consumed = 0`,
    ).bind(id, token_hash, await sha256(state), verifier, id, token_hash, id),
  ]);
  if (!session.results.length) fail(401, "UNAUTHENTICATED");
  if (!request.meta.changes) fail(409, "FACEIT_ALREADY_LINKED");
  return c.json({ authorizationUrl });
});

function releaseRequest(c: Context<AppEnv>, stateHash: string) {
  return c.env.DB.prepare(
    "DELETE FROM faceit_link_requests WHERE state_hash = ?",
  ).bind(stateHash);
}

async function finishLink(
  c: Context<AppEnv>,
  stateHash: string,
  playerId: string,
) {
  const { id } = c.get("account");
  const { token_hash } = c.get("session");
  const requestArgs = [stateHash, token_hash, id, token_hash];
  const [pending, linked] = await c.env.DB.batch([
    c.env.DB.prepare(`SELECT 1 ${validRequest}`).bind(...requestArgs),
    c.env.DB.prepare(
      `INSERT INTO faceit_links (id, user_id, player_id)
       SELECT ?, user_id, ? ${validRequest}
       AND NOT EXISTS (SELECT 1 FROM faceit_privacy_reservations WHERE player_id = ?
       AND (expires_at > ${currentTime} OR (sanction_user_id IS NOT NULL
         AND (sanction_until IS NULL OR sanction_until > ${currentTime}))))
       AND NOT EXISTS (SELECT 1 FROM faceit_links WHERE player_id = ? AND user_id <> ?
       AND unlinked_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-7 days'))
       ON CONFLICT DO NOTHING`,
    ).bind(newId(), playerId, ...requestArgs, playerId, playerId, id),
    releaseRequest(c, stateHash),
  ]);
  if (!pending.results.length) return "invalid";
  if (!linked.meta.changes) return "conflict";
  await readFaceit(c, id);
  return "linked";
}

faceitRouter.get(callbackPath, async (c) => {
  const redirect = (status: string) =>
    c.redirect(`/account?faceit=${status}`, 303);
  const state = c.req.query("state");
  const session = c.get("session");
  if (!session || !state || !/^[\w-]{43}$/.test(state))
    return redirect("invalid");
  const stateHash = await sha256(state);
  const pending = await c.env.DB.prepare(
    `UPDATE faceit_link_requests SET consumed = 1 WHERE state_hash = ? AND session_hash = ?
     AND consumed = 0 AND expires_at > ${currentTime} AND ${validSession} RETURNING verifier`,
  )
    .bind(stateHash, session.token_hash, session.user_id, session.token_hash)
    .first<{ verifier: string }>();
  if (!pending) return redirect("invalid");
  const code = c.req.query("code");
  const error = c.req.query("error");
  if (
    error ||
    !code ||
    code.length > 4096 ||
    !matchesIssuer(c.req.query("iss"))
  ) {
    await releaseRequest(c, stateHash).run();
    return redirect(error === "access_denied" ? "cancelled" : "invalid");
  }
  const playerId = await verifiedPlayerId(
    c.env,
    code,
    pending.verifier,
    callbackUri(c),
  ).catch(() => null);
  if (!playerId) {
    await releaseRequest(c, stateHash).run();
    return redirect("unavailable");
  }
  return redirect(await finishLink(c, stateHash, playerId));
});

faceitRouter.post(
  "/account/faceit/refresh",
  requireAuth,
  csrfGuard,
  async (c) => {
    await throttle(c, `faceit:refresh:${c.get("account").id}`, 1, 300);
    return c.json({ faceit: await refreshOwnFaceit(c) });
  },
);

faceitRouter.post(
  "/account/faceit/unlink",
  requireAuth,
  csrfGuard,
  async (c) => {
    const { id } = c.get("account");
    const { token_hash } = c.get("session");
    await throttle(c, `faceit:unlink:${id}`, 10, 3600);
    const { currentPassword, linkId } = await readJson(
      c,
      z
        .object({
          currentPassword: z.string().min(1).max(1024),
          linkId: z.uuid(),
        })
        .strict(),
    );
    const user = await c.env.DB.prepare(
      `SELECT password_hash ${activeSessionSql}`,
    )
      .bind(id, token_hash)
      .first<{ password_hash: string }>();
    if (!user) fail(401, "UNAUTHENTICATED");
    if (!(await verifyPassword(c, currentPassword, user.password_hash)))
      fail(401, "INVALID_CREDENTIALS");
    const authenticated = `EXISTS (SELECT 1 ${activeSessionSql} AND users.password_hash = ?)`;
    const args = [id, token_hash, user.password_hash];
    const [session, link] = await c.env.DB.batch([
      c.env.DB.prepare(`SELECT 1 WHERE ${authenticated}`).bind(...args),
      c.env.DB.prepare(
        `UPDATE faceit_links SET unlinked_at = ${currentTime}, nickname = NULL, level = NULL, checked_at = NULL,
       refresh_id = NULL, retry_after = NULL, refresh_failed = 0
       WHERE id = ? AND user_id = ? AND unlinked_at IS NULL AND ${authenticated}`,
      ).bind(linkId, id, ...args),
      c.env.DB.prepare(
        "DELETE FROM faceit_link_requests WHERE user_id = ? AND changes() = 1",
      ).bind(id),
    ]);
    if (!session.results.length) fail(401, "UNAUTHENTICATED");
    if (!link.meta.changes) fail(409, "FACEIT_LINK_CHANGED");
    return c.json({ ok: true });
  },
);
