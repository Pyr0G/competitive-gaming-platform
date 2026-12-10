import { randomBytes } from "node:crypto";
import { Hono } from "hono";
import { setCookie } from "hono/cookie";
import type { Context } from "hono";
import { z } from "zod";
import {
  availabilityTimes,
  gamingRoles,
  maxSpokenLanguages,
  spokenLanguages,
} from "../shared/contracts";
import type {
  Account,
  AuthResponse,
  PlayerResponse,
} from "../shared/contracts";
import {
  activeSessionSql,
  clearSessionCookie,
  csrfGuard,
  fail,
  newId,
  readJson,
  requestKey,
  requireAuth,
  runtimeSettings,
  sha256,
  throttle,
  toSessionAccount,
  toGaming,
  toPlayer,
} from "./core";
import type { AppEnv, GamingRow, SessionAccount, UserRow } from "./core";
import { faceitConfigured, readFaceit, readOwnFaceit } from "./faceit";
import {
  dummyPasswordHash,
  passwordHash,
  passwordSchema,
  verifyPassword,
} from "./passwords";
import {
  activationChallengeSql,
  emailSchema,
  emailTokenSchema,
} from "./account-email";

const usernameSchema = z
  .string()
  .max(256)
  .transform((value) => value.normalize("NFKC"))
  .refine(
    (value) =>
      [...value].length >= 3 &&
      [...value].length <= 24 &&
      /^[\p{L}\p{N}][\p{L}\p{M}\p{N}_.-]*$/u.test(value),
  );
const localeSchema = z
  .string()
  .max(64)
  .refine((value) => {
    try {
      return Intl.DateTimeFormat.supportedLocalesOf(value).length === 1;
    } catch {
      return false;
    }
  })
  .transform((value) => Intl.getCanonicalLocales(value)[0]);
const timeZoneSchema = z
  .string()
  .max(64)
  .refine((value) => {
    try {
      new Intl.DateTimeFormat("en", { timeZone: value });
      return true;
    } catch {
      return false;
    }
  })
  .transform(
    (value) =>
      new Intl.DateTimeFormat("en", { timeZone: value }).resolvedOptions()
        .timeZone,
  );
const preferences = {
  language: z.enum(["en", "pl"]).default("en"),
  locale: localeSchema.default("en-GB"),
  timeZone: timeZoneSchema.default("UTC"),
};
const registrationSchema = z
  .object({
    username: usernameSchema,
    email: emailSchema,
    token: emailTokenSchema,
    password: passwordSchema,
    passwordConfirmation: z.string(),
    ...preferences,
  })
  .strict()
  .refine((value) => value.password === value.passwordConfirmation);
const loginSchema = z
  .object({
    identifier: z.string().trim().min(1).max(254),
    password: z.string().max(1024),
  })
  .strict();
const accountSchema = z
  .object({
    username: usernameSchema.optional(),
    bio: z
      .string()
      .refine((value) => [...value].length <= 500)
      .optional(),
    language: z.enum(["en", "pl"]).optional(),
    locale: localeSchema.optional(),
    timeZone: timeZoneSchema.optional(),
  })
  .strict();
const gamingSchema = z
  .object({
    role: z.enum(gamingRoles).nullable(),
    availability: z
      .array(z.enum(availabilityTimes))
      .max(availabilityTimes.length)
      .refine((values) => new Set(values).size === values.length),
    languages: z
      .array(z.enum(spokenLanguages))
      .max(maxSpokenLanguages)
      .refine((values) => new Set(values).size === values.length),
  })
  .strict();
const gamingPatchSchema = gamingSchema.partial();
const changePasswordSchema = z
  .object({
    currentPassword: z.string().max(1024),
    password: passwordSchema,
    passwordConfirmation: z.string(),
  })
  .strict()
  .refine((value) => value.password === value.passwordConfirmation);
export const authRouter = new Hono<AppEnv>();

async function accountDetails(
  c: Context<AppEnv>,
  account: SessionAccount,
): Promise<Account> {
  return {
    ...account,
    faceit: await readOwnFaceit(c, account.id),
    faceitLinkAvailable: faceitConfigured(c.env),
  };
}

async function authResponse(
  c: Context<AppEnv>,
  account = c.get("account") ?? null,
  csrfToken = c.get("session")?.csrf_token ?? null,
): Promise<AuthResponse> {
  return {
    account: account ? await accountDetails(c, account) : null,
    csrfToken,
    localDev: c.env.LOCAL_DEV === "true",
  };
}

async function issueSession(
  c: Context<AppEnv>,
  userId: string,
  expectedPasswordHash: string,
  identifierKey: string,
  initialStatements: D1PreparedStatement[] = [],
): Promise<AuthResponse> {
  const token = randomBytes(32).toString("hex");
  const tokenHash = await sha256(token);
  const csrfToken = randomBytes(32).toString("hex");
  const expiresAt = new Date(
    Date.now() + 7 * 24 * 60 * 60 * 1000,
  ).toISOString();
  const statements = [...initialStatements];
  const insertIndex = statements.length;
  statements.push(
    c.env.DB.prepare(
      "INSERT INTO sessions (token_hash, csrf_token, user_id, expires_at) SELECT ?, ?, id, ? FROM users WHERE id = ? AND password_hash = ? AND banned_at IS NULL AND deleted_at IS NULL AND ? IN (username_key, email_key)",
    ).bind(
      tokenHash,
      csrfToken,
      expiresAt,
      userId,
      expectedPasswordHash,
      identifierKey,
    ),
  );
  const previousSession = c.get("session");
  if (previousSession)
    statements.push(
      c.env.DB.prepare(
        "DELETE FROM sessions WHERE token_hash = ? AND changes() = 1",
      ).bind(previousSession.token_hash),
    );
  statements.push(
    c.env.DB.prepare(
      "DELETE FROM sessions WHERE token_hash IN (SELECT token_hash FROM sessions WHERE expires_at <= ? LIMIT 100)",
    ).bind(new Date().toISOString()),
  );
  statements.push(
    c.env.DB.prepare(
      "DELETE FROM sessions WHERE user_id = ? AND token_hash <> ? AND EXISTS (SELECT 1 FROM sessions WHERE token_hash = ?) AND token_hash NOT IN (SELECT token_hash FROM sessions WHERE user_id = ? AND token_hash <> ? ORDER BY created_at DESC, token_hash DESC LIMIT 19)",
    ).bind(userId, tokenHash, tokenHash, userId, tokenHash),
  );
  const results = await c.env.DB.batch(statements);
  if (initialStatements.length && results[0].meta.changes < 1)
    fail(400, "INVALID_EMAIL_TOKEN");
  if (results[insertIndex].meta.changes !== 1) fail(401, "INVALID_CREDENTIALS");
  const user = await c.env.DB.prepare(
    "SELECT * FROM users WHERE id = ? AND banned_at IS NULL AND deleted_at IS NULL",
  )
    .bind(userId)
    .first<UserRow>();
  if (!user) fail(401, "UNAUTHENTICATED");
  const settings = runtimeSettings(c);
  setCookie(c, settings.cookieName, token, {
    httpOnly: true,
    secure: settings.secure,
    sameSite: "Lax",
    path: "/",
    maxAge: 7 * 24 * 60 * 60,
  });
  return authResponse(c, toSessionAccount(user), csrfToken);
}

function uniqueConflict(error: unknown): boolean {
  return (
    error instanceof Error && /UNIQUE constraint failed/.test(error.message)
  );
}

authRouter.get("/auth/me", async (c) => c.json(await authResponse(c)));

authRouter.post("/auth/register", async (c) => {
  await throttle(c, `register:ip:${requestKey(c)}`, 30, 3600);
  const body = await readJson(c, registrationSchema);
  const tokenHash = await sha256(body.token);
  const emailKey = body.email.toLowerCase();
  const challenge = await c.env.DB.prepare(
    `SELECT email_key ${activationChallengeSql}`,
  )
    .bind(tokenHash)
    .first<{ email_key: string }>();
  if (!challenge) fail(400, "INVALID_EMAIL_TOKEN");
  if (challenge.email_key !== emailKey) fail(400, "ACTIVATION_EMAIL_MISMATCH");
  const id = newId();
  const hash = await passwordHash(c, body.password);
  try {
    const response = await issueSession(c, id, hash, emailKey, [
      c.env.DB.prepare(
        `INSERT INTO users (id, username, username_key, email, email_key, password_hash, language, locale, time_zone, email_verified_at)
         SELECT ?, ?, ?, email, email_key, ?, ?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ','now') ${activationChallengeSql} AND email_key = ?`,
      ).bind(
        id,
        body.username,
        body.username.toLowerCase(),
        hash,
        body.language,
        body.locale,
        body.timeZone,
        tokenHash,
        emailKey,
      ),
    ]);
    return c.json(response, 201);
  } catch (error) {
    if (uniqueConflict(error)) fail(409, "ACCOUNT_UNAVAILABLE");
    throw error;
  }
});

authRouter.post("/auth/login", async (c) => {
  await throttle(c, `login:ip:${requestKey(c)}`, 30, 900);
  const body = await readJson(c, loginSchema);
  const key = body.identifier.normalize("NFKC").toLowerCase();
  await throttle(c, `login:identifier:${key}`, 10, 900);
  const user = await c.env.DB.prepare(
    "SELECT * FROM users WHERE deleted_at IS NULL AND (username_key = ? OR email_key = ?) LIMIT 1",
  )
    .bind(key, key)
    .first<UserRow>();
  const valid = await verifyPassword(
    c,
    body.password,
    user?.password_hash ?? dummyPasswordHash,
  );
  if (!user || !valid) fail(401, "INVALID_CREDENTIALS");
  if (user.banned_at) fail(403, "ACCOUNT_BANNED");
  return c.json(await issueSession(c, user.id, user.password_hash, key));
});

authRouter.post("/auth/logout", requireAuth, csrfGuard, async (c) => {
  await c.env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?")
    .bind(c.get("session").token_hash)
    .run();
  clearSessionCookie(c);
  return c.json({});
});

authRouter.patch("/account", requireAuth, csrfGuard, async (c) => {
  const account = c.get("account");
  await throttle(c, `account:update:${account.id}`, 30, 3600);
  const body = await readJson(c, accountSchema);
  try {
    const result = await c.env.DB.prepare(
      `UPDATE users SET username = COALESCE(?, username), username_key = COALESCE(?, username_key),
         bio = COALESCE(?, bio), language = COALESCE(?, language),
         locale = COALESCE(?, locale), time_zone = COALESCE(?, time_zone)
       WHERE id = ? AND EXISTS (SELECT 1 ${activeSessionSql})`,
    )
      .bind(
        body.username ?? null,
        body.username?.toLowerCase() ?? null,
        body.bio ?? null,
        body.language ?? null,
        body.locale ?? null,
        body.timeZone ?? null,
        account.id,
        account.id,
        c.get("session").token_hash,
      )
      .run();
    if (result.meta.changes !== 1) fail(401, "UNAUTHENTICATED");
  } catch (error) {
    if (uniqueConflict(error)) fail(409, "ACCOUNT_UNAVAILABLE");
    throw error;
  }
  const updated = await c.env.DB.prepare(
    "SELECT * FROM users WHERE id = ? AND banned_at IS NULL AND deleted_at IS NULL",
  )
    .bind(account.id)
    .first<UserRow>();
  if (!updated) fail(401, "UNAUTHENTICATED");
  return c.json({
    account: await accountDetails(c, toSessionAccount(updated)),
  });
});

authRouter.on(
  ["PUT", "PATCH"],
  "/account/gaming",
  requireAuth,
  csrfGuard,
  async (c) => {
    const account = c.get("account");
    await throttle(c, `account:gaming:${account.id}`, 30, 3600);
    const body = await readJson(
      c,
      c.req.method === "PUT" ? gamingSchema : gamingPatchSchema,
    );
    const { availability, languages } = body;
    const updated = await c.env.DB.prepare(
      `UPDATE users SET game_role = CASE WHEN ? THEN ? ELSE game_role END,
       availability = COALESCE(?, availability), spoken_languages = COALESCE(?, spoken_languages)
     WHERE id = ? AND EXISTS (SELECT 1 ${activeSessionSql}) RETURNING *`,
    )
      .bind(
        Number(body.role !== undefined),
        body.role ?? null,
        availability
          ? JSON.stringify(
              availabilityTimes.filter((time) => availability.includes(time)),
            )
          : null,
        languages
          ? JSON.stringify(
              spokenLanguages.filter((language) =>
                languages.includes(language),
              ),
            )
          : null,
        account.id,
        account.id,
        c.get("session").token_hash,
      )
      .first<UserRow>();
    if (!updated) fail(401, "UNAUTHENTICATED");
    return c.json({
      account: await accountDetails(c, toSessionAccount(updated)),
    });
  },
);

authRouter.post("/account/password", requireAuth, csrfGuard, async (c) => {
  const account = c.get("account");
  await throttle(c, `account:password:${account.id}`, 10, 3600);
  const body = await readJson(c, changePasswordSchema);
  const user = await c.env.DB.prepare(
    "SELECT * FROM users WHERE id = ? AND banned_at IS NULL AND deleted_at IS NULL",
  )
    .bind(account.id)
    .first<UserRow>();
  if (!user) fail(401, "UNAUTHENTICATED");
  if (!(await verifyPassword(c, body.currentPassword, user.password_hash)))
    fail(401, "INVALID_CREDENTIALS");
  const hash = await passwordHash(c, body.password);
  const results = await c.env.DB.batch([
    c.env.DB.prepare(
      `UPDATE users SET password_hash = ? WHERE id = ? AND password_hash = ?
       AND EXISTS (SELECT 1 ${activeSessionSql})`,
    ).bind(
      hash,
      account.id,
      user.password_hash,
      account.id,
      c.get("session").token_hash,
    ),
    c.env.DB.prepare(
      "DELETE FROM sessions WHERE user_id = ? AND changes() > 0",
    ).bind(account.id),
  ]);
  if (!results[0].meta.changes) {
    const active = await c.env.DB.prepare(`SELECT 1 ${activeSessionSql}`)
      .bind(account.id, c.get("session").token_hash)
      .first();
    fail(401, active ? "INVALID_CREDENTIALS" : "UNAUTHENTICATED");
  }
  clearSessionCookie(c);
  return c.json({});
});

authRouter.get("/players/:id", async (c) => {
  const parsed = z.uuid().safeParse(c.req.param("id"));
  if (!parsed.success) fail(404, "NOT_FOUND");
  const player = await c.env.DB.prepare(
    "SELECT id, username, bio, created_at, game_role, availability, spoken_languages FROM users WHERE id = ? AND banned_at IS NULL AND deleted_at IS NULL",
  )
    .bind(parsed.data)
    .first<
      Pick<UserRow, "id" | "username" | "bio" | "created_at"> & GamingRow
    >();
  if (!player) fail(404, "NOT_FOUND");
  const viewer = c.get("account");
  let relationship = null;
  if (viewer && viewer.id !== player.id) {
    const state = await c.env.DB.prepare(
      "SELECT EXISTS(SELECT 1 FROM blocks WHERE blocker_id = ?1 AND blocked_id = ?2) AS by_me, EXISTS(SELECT 1 FROM blocks WHERE blocker_id = ?2 AND blocked_id = ?1) AS by_other",
    )
      .bind(viewer.id, player.id)
      .first<{ by_me: number; by_other: number }>();
    relationship = {
      blockedByMe: Boolean(state?.by_me),
      blockedByOther: Boolean(state?.by_other),
    };
  }
  const response: PlayerResponse = {
    player: toPlayer(player),
    gaming: toGaming(player),
    faceit: await readFaceit(c, player.id),
    relationship,
  };
  return c.json(response);
});
