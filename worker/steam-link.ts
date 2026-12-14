import { randomBytes } from "node:crypto";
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
  type AppEnv,
  type Bindings,
} from "./core";
import { providerKey } from "./integrations";
import { confirmedSteamId, steamAuthorizationUrl } from "./steam-openid";
import { fetchSteamProfile } from "./steam-profile";

export const steamRouter = new Hono<AppEnv>();
const base = "/account/game-accounts/steam";
const callback = `${base}/callback`;
const currentTime = "strftime('%Y-%m-%dT%H:%M:%fZ','now')";
const active = `EXISTS (SELECT 1 ${activeSessionSql})`;
const pending = `FROM steam_link_requests WHERE state_hash = ? AND session_hash = ?
  AND policy = ? AND expires_at > ${currentTime} AND consumed = 1 AND ${active}`;
const consent = z
  .object({
    consent: z.literal(true),
    countries: z
      .array(z.string().regex(/^[A-Z]{2}$/))
      .min(1)
      .max(249),
  })
  .strict();

export function steamCountries(env: Bindings) {
  const values = env.STEAM_STORAGE_COUNTRIES?.split(",").map((code) =>
    code.trim().toUpperCase(),
  );
  if (!values?.length || values.length > 249) return [];
  const regions = new Intl.DisplayNames("en", {
    type: "region",
    fallback: "none",
  });
  if (
    values.some(
      (code) =>
        !/^[A-Z]{2}$/.test(code) ||
        ["EU", "EZ", "UN", "QO", "ZZ", "XA", "XB"].includes(code) ||
        !regions.of(code),
    )
  )
    return [];
  return [...new Set(values)].sort();
}

export function steamPolicy(countries: string[]) {
  return countries.length ? `v1:${countries.join(",")}` : null;
}

function returnTo(c: Context<AppEnv>, state: string) {
  return `${runtimeSettings(c).origin}/api${callback}?state=${state}`;
}

steamRouter.get("/steam/privacy", (c) =>
  c.json({ countries: steamCountries(c.env) }),
);

steamRouter.post(`${base}/start`, requireAuth, csrfGuard, async (c) => {
  const { id } = c.get("account");
  const session = c.get("session").token_hash;
  await throttle(c, `steam:start:${id}`, 10, 600);
  const policy = steamPolicy(steamCountries(c.env));
  if (!policy || !providerKey(c.env, "steam")) fail(503, "SERVICE_UNAVAILABLE");
  const body = await readJson(c, consent);
  if (policy !== steamPolicy(body.countries))
    fail(409, "GAME_ACCOUNT_RELINK_REQUIRED");
  const state = randomBytes(32).toString("base64url");
  const result = await c.env.DB.prepare(
    `INSERT INTO steam_link_requests (user_id, session_hash, state_hash, policy, expires_at)
     SELECT ?, ?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ','now','+10 minutes')
     WHERE ${active} AND NOT EXISTS (SELECT 1 FROM player_game_accounts WHERE user_id = ? AND provider = 'steam')
     ON CONFLICT(user_id) DO UPDATE SET session_hash = excluded.session_hash,
     state_hash = excluded.state_hash, policy = excluded.policy, expires_at = excluded.expires_at, consumed = 0`,
  )
    .bind(id, session, await sha256(state), policy, id, session, id)
    .run();
  if (!result.meta.changes) fail(409, "GAME_ACCOUNT_RELINK_REQUIRED");
  return c.json({
    url: steamAuthorizationUrl(runtimeSettings(c).origin, returnTo(c, state)),
  });
});

steamRouter.get(callback, async (c) => {
  const redirect = (status: string) =>
    c.redirect(`/settings?steam=${status}#settings-game-accounts`, 303);
  const session = c.get("session");
  if (c.req.method !== "GET" || !session || c.req.url.length > 8192)
    return redirect("invalid");
  const url = new URL(c.req.url);
  const query = url.searchParams;
  const state = query.get("state");
  if (
    url.origin !== runtimeSettings(c).origin ||
    !state ||
    query.getAll("state").length !== 1 ||
    !/^[\w-]{43}$/.test(state)
  )
    return redirect("invalid");
  const policy = steamPolicy(steamCountries(c.env));
  if (!policy || !providerKey(c.env, "steam")) return redirect("unavailable");
  const hash = await sha256(state);
  const args = [
    hash,
    session.token_hash,
    policy,
    session.user_id,
    session.token_hash,
  ];
  const db = c.env.DB;
  const claim = await db
    .prepare(
      `UPDATE steam_link_requests SET consumed = 1
     WHERE state_hash = ? AND session_hash = ? AND policy = ?
     AND expires_at > ${currentTime} AND consumed = 0 AND ${active}`,
    )
    .bind(...args)
    .run();
  if (!claim.meta.changes) return redirect("invalid");
  try {
    if (query.get("openid.mode") === "cancel") return redirect("cancelled");
    const id = await confirmedSteamId(query, returnTo(c, state));
    if (
      !id ||
      !(await db
        .prepare(`SELECT 1 ${pending}`)
        .bind(...args)
        .first())
    )
      return redirect("invalid");
    const { data, fetchedAt } = await fetchSteamProfile(c.env, id);
    const saved = await db
      .prepare(
        `INSERT INTO player_game_accounts
       (id, user_id, provider, game, lookup, external_id, display_name, play_hours,
        verification, source, synced_at, verified_at, steam_policy)
       SELECT ?, user_id, 'steam', 'cs2', ?, ?, ?, ?, 'verified', 'live', ?, ${currentTime}, policy
       ${pending} ON CONFLICT DO NOTHING`,
      )
      .bind(
        newId(),
        id,
        id,
        data.displayName,
        data.playHours,
        fetchedAt,
        ...args,
      )
      .run();
    if (saved.meta.changes) return redirect("linked");
    return redirect(
      (await db
        .prepare(`SELECT 1 ${pending}`)
        .bind(...args)
        .first())
        ? "taken"
        : "invalid",
    );
  } catch {
    return redirect("unavailable");
  } finally {
    await db
      .prepare("DELETE FROM steam_link_requests WHERE state_hash = ?")
      .bind(hash)
      .run();
  }
});
