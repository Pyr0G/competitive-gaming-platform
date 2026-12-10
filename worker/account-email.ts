import { randomBytes } from "node:crypto";
import { Hono, type Context } from "hono";
import { z } from "zod";
import {
  requireAccountMailConfiguration,
  sendAccountMail,
} from "./account-mail";
import {
  activeSessionSql,
  csrfGuard,
  fail,
  newId,
  readJson,
  requestKey,
  requireAuth,
  sha256,
  throttle,
  type AppEnv,
  type UserRow,
} from "./core";
import { passwordHash, passwordSchema, verifyPassword } from "./passwords";

type Mail = Parameters<typeof sendAccountMail>[1];
type MailKind = "activation" | "recovery";
export const emailSchema = z.string().trim().max(254).pipe(z.email());
export const emailTokenSchema = z.string().regex(/^[a-f0-9]{64}$/);
const emailRequestSchema = z
  .object({
    email: emailSchema,
    language: z.enum(["en", "pl"]).default("en"),
  })
  .strict();
const recoverySchema = z
  .object({
    token: emailTokenSchema,
    password: passwordSchema,
    passwordConfirmation: z.string(),
  })
  .strict()
  .refine((value) => value.password === value.passwordConfirmation);
const changeRequestSchema = z
  .object({
    email: emailSchema,
    currentPassword: z.string().max(1024),
  })
  .strict();

export const activationChallengeSql = `FROM account_email_challenges
  WHERE token_hash = ? AND kind = 'activation' AND expires_at > unixepoch()
  AND NOT EXISTS (SELECT 1 FROM users WHERE users.email_key = account_email_challenges.email_key)`;

const recoveryChallengeSql = `FROM account_email_challenges AS ch JOIN users ON users.id = ch.user_id
  WHERE ch.token_hash = ? AND ch.kind = 'recovery' AND ch.expires_at > unixepoch()
  AND users.banned_at IS NULL AND users.email_verified_at IS NOT NULL AND users.email_key = ch.email_key`;

const changeChallengeSql = `FROM account_email_challenges AS ch JOIN sessions ON sessions.token_hash = ch.session_hash
  JOIN users ON users.id = ch.user_id AND users.id = sessions.user_id
  WHERE ch.token_hash = ? AND ch.kind = 'confirm-email' AND ch.expires_at > unixepoch()
  AND users.banned_at IS NULL AND sessions.expires_at > strftime('%Y-%m-%dT%H:%M:%fZ','now')
  AND NOT EXISTS (SELECT 1 FROM users AS owner WHERE owner.email_key = ch.email_key AND owner.id <> ch.user_id)`;

async function deliver(c: Context<AppEnv>, mail: Mail) {
  const delivery = sendAccountMail(c, mail).catch(() => {
    console.error("Account email delivery failed", mail.kind);
  });
  if (c.env.LOCAL_DEV === "true") await delivery;
  else c.executionCtx.waitUntil(delivery);
}

function cleanup(db: D1Database) {
  return db.prepare(`DELETE FROM account_email_challenges WHERE token_hash IN (
    SELECT token_hash FROM account_email_challenges WHERE expires_at <= unixepoch() LIMIT 100)`);
}

function dailyLimit(configured: string | undefined, defaultLimit: number) {
  if (configured === undefined) return defaultLimit;
  const limit = Number(configured);
  if (!/^[1-9][0-9]*$/.test(configured) || !Number.isSafeInteger(limit))
    fail(503, "CONFIGURATION_ERROR");
  return limit;
}

function mailBudget(c: Context<AppEnv>, changeUserId?: string) {
  const db = c.env.DB;
  const cutoff = Math.floor(Date.now() / 1000) - 86400;
  const isChange = changeUserId !== undefined;
  const table = isChange
    ? "email_change_mail_budget"
    : "activation_mail_budget";
  const limit = isChange
    ? dailyLimit(c.env.EMAIL_CHANGE_DAILY_LIMIT, 10)
    : dailyLimit(c.env.EMAIL_ACTIVATION_DAILY_LIMIT, 60);
  const global = `SELECT sent_at FROM ${table} WHERE sent_at > ? ORDER BY sent_at DESC LIMIT 1 OFFSET ?`;
  const capacity = isChange
    ? `SELECT sent_at FROM (${global}) UNION ALL SELECT sent_at FROM (
       SELECT sent_at FROM email_change_mail_budget WHERE sent_at > ? AND user_id = ? ORDER BY sent_at DESC LIMIT 1 OFFSET 2
       ) ORDER BY sent_at DESC LIMIT 1`
    : global;
  const values = isChange
    ? [cutoff, limit - 1, cutoff, changeUserId]
    : [cutoff, limit - 1];
  return {
    prune: db
      .prepare(
        `DELETE FROM ${table} WHERE id IN (SELECT id FROM ${table} WHERE sent_at <= ? LIMIT 100)`,
      )
      .bind(cutoff),
    check: db.prepare(capacity).bind(...values),
    available: `NOT EXISTS (${capacity})`,
    values,
  };
}

function checkCapacity(
  c: Context<AppEnv>,
  capacity: D1Result<{ sent_at: number }>,
) {
  if (capacity.results.length) {
    const seconds = Math.floor(Date.now() / 1000);
    c.header(
      "Retry-After",
      String(Math.max(1, capacity.results[0].sent_at + 86400 - seconds)),
    );
    fail(429, "RATE_LIMITED");
  }
}

async function issueActivation(
  c: Context<AppEnv>,
  tokenHash: string,
  email: string,
  emailKey: string,
) {
  const db = c.env.DB;
  const budget = mailBudget(c);
  const [, , capacity, issued] = await db.batch<{
    sent_at: number;
    email: string;
  }>([
    cleanup(db),
    budget.prune,
    budget.check,
    db
      .prepare(
        `INSERT INTO account_email_challenges(token_hash, kind, email, email_key, expires_at)
      SELECT ?, 'activation', ?, ?, unixepoch() + 86400
      WHERE ${budget.available}
      AND NOT EXISTS (SELECT 1 FROM users WHERE email_key = ?) RETURNING email`,
      )
      .bind(tokenHash, email, emailKey, ...budget.values, emailKey),
    db
      .prepare(
        `INSERT INTO activation_mail_budget(sent_at)
      SELECT unixepoch() WHERE changes() = 0 AND ${budget.available}`,
      )
      .bind(...budget.values),
  ]);
  checkCapacity(c, capacity);
  return issued.results[0];
}

async function issueRecovery(
  c: Context<AppEnv>,
  tokenHash: string,
  emailKey: string,
) {
  const db = c.env.DB;
  const limit = dailyLimit(c.env.EMAIL_RECOVERY_DAILY_LIMIT, 10);
  const sourceLimit = Math.max(1, Math.min(3, Math.floor(limit / 2)));
  const sourceKey = await sha256(`email:recovery:ip:${requestKey(c)}`);
  const [, , , issued] = await db.batch<{ email: string; user_id: string }>([
    cleanup(db),
    db.prepare(`DELETE FROM recovery_mail_budget WHERE id IN (
      SELECT id FROM recovery_mail_budget WHERE sent_at <= unixepoch() - 86400 LIMIT 100)`),
    db
      .prepare(
        `INSERT INTO recovery_mail_budget(id, source_key, sent_at)
         SELECT ?1, ?2, unixepoch()
         WHERE NOT EXISTS (SELECT 1 FROM recovery_mail_budget
                           WHERE sent_at > unixepoch() - 86400 LIMIT 1 OFFSET ?3)
         AND NOT EXISTS (SELECT 1 FROM recovery_mail_budget
                         WHERE source_key = ?2 AND sent_at > unixepoch() - 86400 LIMIT 1 OFFSET ?4)`,
      )
      .bind(tokenHash, sourceKey, limit - 1, sourceLimit - 1),
    db
      .prepare(
        `INSERT INTO account_email_challenges(token_hash, kind, email, email_key, user_id, expires_at)
      SELECT ?, 'recovery', email, email_key, id, unixepoch() + 900 FROM users
      WHERE changes() > 0 AND email_key = ? AND banned_at IS NULL AND email_verified_at IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM recovery_mail_budget
                      WHERE user_id = users.id AND sent_at > unixepoch() - 86400 LIMIT 1 OFFSET 2)
      RETURNING email, user_id`,
      )
      .bind(tokenHash, emailKey),
  ]);
  return issued.results[0];
}

async function requestPublicEmail(c: Context<AppEnv>, kind: MailKind) {
  requireAccountMailConfiguration(c);
  await throttle(
    c,
    `email:${kind}:ip:${requestKey(c)}`,
    kind === "activation" ? 10 : 30,
    3600,
  );
  const { email, language } = await readJson(c, emailRequestSchema);
  const emailKey = email.toLowerCase();
  await throttle(c, `email:${kind}:target:${emailKey}`, 3, 3600);
  const token = randomBytes(32).toString("hex");
  const tokenHash = await sha256(token);
  const recipient: { email: string; user_id?: string } | undefined =
    kind === "activation"
      ? await issueActivation(c, tokenHash, email, emailKey)
      : await issueRecovery(c, tokenHash, emailKey);
  if (recipient)
    await deliver(c, {
      kind,
      to: recipient.email,
      language,
      token,
      ownerId: recipient.user_id,
    });
  return c.json({}, 202);
}

export const accountEmailRouter = new Hono<AppEnv>();

accountEmailRouter.post("/auth/register/request", (c) =>
  requestPublicEmail(c, "activation"),
);
accountEmailRouter.post("/auth/recovery/request", (c) =>
  requestPublicEmail(c, "recovery"),
);

accountEmailRouter.post("/auth/recovery/confirm", async (c) => {
  await throttle(c, `email:recovery:confirm:${requestKey(c)}`, 30, 3600);
  const body = await readJson(c, recoverySchema);
  const tokenHash = await sha256(body.token);
  const recipient = await c.env.DB.prepare(
    `SELECT users.id, users.email, users.language ${recoveryChallengeSql}`,
  )
    .bind(tokenHash)
    .first<Pick<UserRow, "id" | "email" | "language">>();
  if (!recipient) fail(400, "INVALID_EMAIL_TOKEN");
  const hash = await passwordHash(c, body.password);
  const [updated] = await c.env.DB.batch([
    c.env.DB.prepare(
      `UPDATE users SET password_hash = ?
      WHERE id = (SELECT ch.user_id ${recoveryChallengeSql})`,
    ).bind(hash, tokenHash),
    c.env.DB.prepare(
      "DELETE FROM sessions WHERE user_id = ? AND changes() > 0",
    ).bind(recipient.id),
  ]);
  if (!updated.meta.changes) fail(400, "INVALID_EMAIL_TOKEN");
  await deliver(c, {
    kind: "password-reset",
    to: recipient.email,
    ownerId: recipient.id,
    language: recipient.language,
  });
  return c.json({});
});

accountEmailRouter.post(
  "/account/email/request",
  requireAuth,
  csrfGuard,
  async (c) => {
    requireAccountMailConfiguration(c);
    const { id } = c.get("account");
    await throttle(c, `email:change:account:${id}`, 10, 3600);
    const { email, currentPassword } = await readJson(c, changeRequestSchema);
    const emailKey = email.toLowerCase();
    const sessionHash = c.get("session").token_hash;
    const user = await c.env.DB.prepare(`SELECT users.* ${activeSessionSql}`)
      .bind(id, sessionHash)
      .first<UserRow>();
    if (!user) fail(401, "UNAUTHENTICATED");
    if (!(await verifyPassword(c, currentPassword, user.password_hash)))
      fail(401, "INVALID_CREDENTIALS");
    await throttle(c, `email:change:target:${emailKey}`, 3, 3600);
    const token = randomBytes(32).toString("hex");
    const tokenHash = await sha256(token);
    const budget = mailBudget(c, id);
    const admission = newId();
    const [, , capacity, admitted, , result] = await c.env.DB.batch<{
      sent_at: number;
    }>([
      cleanup(c.env.DB),
      budget.prune,
      budget.check,
      c.env.DB.prepare(
        `INSERT INTO email_change_mail_budget(id, user_id, sent_at)
         SELECT ?, users.id, unixepoch() ${activeSessionSql}
         AND users.password_hash = ? AND users.email_key = ? AND ${budget.available}`,
      ).bind(
        admission,
        id,
        sessionHash,
        user.password_hash,
        user.email_key,
        ...budget.values,
      ),
      c.env.DB.prepare(
        "DELETE FROM account_email_challenges WHERE user_id = ? AND kind = 'confirm-email' AND changes() > 0",
      ).bind(id),
      c.env.DB.prepare(
        `INSERT INTO account_email_challenges(token_hash, kind, email, email_key, user_id, session_hash, expires_at)
      SELECT ?, 'confirm-email', ?, ?, users.id, ?, unixepoch() + 1800 FROM email_change_mail_budget
      JOIN users ON users.id = email_change_mail_budget.user_id WHERE email_change_mail_budget.id = ?
      AND (users.email_key <> ? OR users.email_verified_at IS NULL)
      AND NOT EXISTS (SELECT 1 FROM users AS owner WHERE owner.email_key = ? AND owner.id <> users.id)`,
      ).bind(
        tokenHash,
        email,
        emailKey,
        sessionHash,
        admission,
        emailKey,
        emailKey,
      ),
    ]);
    checkCapacity(c, capacity);
    if (!admitted.meta.changes) fail(401, "UNAUTHENTICATED");
    if (result.meta.changes)
      await deliver(c, {
        kind: "confirm-email",
        to: email,
        ownerId: id,
        language: user.language,
        username: user.username,
        token,
      });
    return c.json({}, 202);
  },
);

accountEmailRouter.post("/account/email/confirm", async (c) => {
  await throttle(c, `email:change:confirm:${requestKey(c)}`, 30, 3600);
  const { token } = await readJson(
    c,
    z.object({ token: emailTokenSchema }).strict(),
  );
  const tokenHash = await sha256(token);
  const pending = await c.env.DB.prepare(
    `SELECT ch.user_id, ch.session_hash, ch.email AS new_email, ch.email_key AS new_key,
    users.email, users.email_key, users.language, users.email_verified_at ${changeChallengeSql}`,
  )
    .bind(tokenHash)
    .first<
      Pick<
        UserRow,
        "email" | "email_key" | "language" | "email_verified_at"
      > & {
        user_id: string;
        session_hash: string;
        new_email: string;
        new_key: string;
      }
    >();
  if (!pending) fail(400, "INVALID_EMAIL_TOKEN");
  const changedAddress = pending.email_key !== pending.new_key;
  const [updated] = await c.env.DB.batch([
    c.env.DB.prepare(
      `UPDATE users SET email = ?, email_key = ?, email_verified_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
      WHERE id = (SELECT ch.user_id ${changeChallengeSql})`,
    ).bind(pending.new_email, pending.new_key, tokenHash),
    c.env.DB.prepare(
      "DELETE FROM sessions WHERE user_id = ? AND token_hash <> ? AND ? AND changes() > 0",
    ).bind(pending.user_id, pending.session_hash, Number(changedAddress)),
  ]);
  if (!updated.meta.changes) fail(400, "INVALID_EMAIL_TOKEN");
  if (changedAddress && pending.email_verified_at) {
    await deliver(c, {
      kind: "email-changed",
      to: pending.email,
      ownerId: pending.user_id,
      language: pending.language,
    });
  }
  return c.json({});
});
