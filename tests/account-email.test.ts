import { env } from "cloudflare:workers";
import {
  createExecutionContext,
  waitOnExecutionContext,
} from "cloudflare:test";
import { expect, it } from "vitest";
import type { AuthResponse } from "../shared/contracts";
import { sha256 } from "../worker/core";
import app from "../worker/index";
import {
  activationToken,
  emailToken,
  legacyPlayer,
  login,
  origin,
  password,
  register,
  request,
  type Client,
} from "./client";

const replacementPassword = "A new synthetic password 123";
const enrollment = {
  username: "ActivationPlayer",
  password,
  passwordConfirmation: password,
};

function resetPassword(token: string) {
  return request("/auth/recovery/confirm", "POST", {
    token,
    password: replacementPassword,
    passwordConfirmation: replacementPassword,
  });
}

function requestRecovery(email: string) {
  return request("/auth/recovery/request", "POST", { email });
}

async function expectRecoveryAccepted(email: string, dailyLimit?: string) {
  const response = await app.request(
    origin + "/api/auth/recovery/request",
    {
      method: "POST",
      headers: { Origin: origin, "Content-Type": "application/json" },
      body: JSON.stringify({ email }),
    },
    { ...env, EMAIL_RECOVERY_DAILY_LIMIT: dailyLimit },
  );
  expect(response.status).toBe(202);
  expect(await response.json()).toEqual({});
  expect(response.headers.has("Retry-After")).toBe(false);
  expect(response.headers.has("Set-Cookie")).toBe(false);
}

function requestAddress(
  client: Client,
  email: string,
  currentPassword = password,
) {
  return request(
    "/account/email/request",
    "POST",
    { email, currentPassword },
    client,
  );
}

function confirmAddress(token: string) {
  return request("/account/email/confirm", "POST", { token });
}

it.each([
  { RESEND_API_KEY: "", EMAIL_FROM: "accounts@example.com" },
  { RESEND_API_KEY: "synthetic-key", EMAIL_FROM: "" },
])(
  "rejects mail requests before modifying challenges when delivery is unconfigured",
  async (mailConfig) => {
    const owner = await register("MailConfigPlayer");
    const pending = "pending@example.com";
    await requestAddress(owner, pending);
    const token = await emailToken(pending, "confirm-email");
    const origin = "https://cgp.example";
    const context = createExecutionContext();
    for (const [path, body] of [
      ["/auth/register/request", { email: "new@example.com" }],
      ["/auth/recovery/request", { email: owner.account.email }],
      ["/auth/recovery/request", { email: "unknown@example.com" }],
      [
        "/account/email/request",
        { email: "other@example.com", currentPassword: password },
      ],
    ] as const) {
      const response = await app.request(
        origin + "/api" + path,
        {
          method: "POST",
          headers: {
            Origin: origin,
            "Content-Type": "application/json",
            Cookie: owner.cookie.replace("cgp_session=", "__Host-cgp_session="),
            "X-CSRF-Token": owner.csrf,
          },
          body: JSON.stringify(body),
        },
        { ...env, LOCAL_DEV: "false", APP_ORIGIN: origin, ...mailConfig },
        context,
      );
      expect(response.status).toBe(503);
      expect(await response.json()).toEqual({
        error: { code: "CONFIGURATION_ERROR" },
      });
    }
    await waitOnExecutionContext(context);
    expect(
      await env.DB.prepare(
        "SELECT COUNT(*) FROM account_email_challenges",
      ).first("COUNT(*)"),
    ).toBe(1);
    expect(
      await env.DB.prepare("SELECT COUNT(*) FROM activation_mail_budget").first(
        "COUNT(*)",
      ),
    ).toBe(1);
    expect(
      await env.DB.prepare(
        "SELECT COUNT(*) FROM email_change_mail_budget",
      ).first("COUNT(*)"),
    ).toBe(1);
    expect(
      await env.DB.prepare("SELECT COUNT(*) FROM recovery_mail_budget").first(
        "COUNT(*)",
      ),
    ).toBe(0);
    expect((await confirmAddress(token)).status).toBe(200);
  },
);

async function mailCount(email: string, kind: string) {
  return env.DB.prepare(
    "SELECT COUNT(*) AS count FROM local_email_outbox WHERE recipient = ? COLLATE NOCASE AND kind = ?",
  )
    .bind(email, kind)
    .first<number>("count");
}

it("keeps signup pending until the mailbox owner completes it and accepts a token only once", async () => {
  const email = "activation@example.com";
  const token = await activationToken(email);
  expect(
    await env.DB.prepare("SELECT COUNT(*) AS count FROM users").first("count"),
  ).toBe(0);
  expect(
    await env.DB.prepare(
      "SELECT token_hash FROM account_email_challenges",
    ).first("token_hash"),
  ).toBe(await sha256(token));
  expect(
    (await request("/auth/register", "POST", { ...enrollment, email })).status,
  ).toBe(400);
  expect((await resetPassword(token)).status).toBe(400);
  const mismatch = await request("/auth/register", "POST", {
    ...enrollment,
    token,
    email: "wrong@example.com",
  });
  expect(mismatch.status).toBe(400);
  expect(await mismatch.json()).toEqual({
    error: { code: "ACTIVATION_EMAIL_MISMATCH" },
  });
  const responses = await Promise.all(
    [0, 1].map(() =>
      request("/auth/register", "POST", {
        ...enrollment,
        token,
        email: email.toUpperCase(),
      }),
    ),
  );
  expect(responses.map((r) => r.status).sort()).toEqual([201, 400]);
  const success = responses.find((r) => r.status === 201)!;
  expect((await success.json<AuthResponse>()).account).toMatchObject({
    email,
    emailVerified: true,
  });
  expect(
    await env.DB.prepare("SELECT COUNT(*) AS count FROM sessions").first(
      "count",
    ),
  ).toBe(1);
});

it("expires activation links, bounds resends, and lets the owner retry with a different username", async () => {
  const email = "retry@example.com";
  await register(enrollment.username);
  const token = await activationToken(email);
  await env.DB.prepare(
    "UPDATE account_email_challenges SET expires_at = 0 WHERE token_hash = ?",
  )
    .bind(await sha256(token))
    .run();
  expect(
    (await request("/auth/register", "POST", { ...enrollment, token, email }))
      .status,
  ).toBe(400);
  const replacement = await activationToken(email);
  expect(
    (
      await request("/auth/register", "POST", {
        ...enrollment,
        email,
        token: replacement,
      })
    ).status,
  ).toBe(409);
  expect(
    (
      await request("/auth/register", "POST", {
        ...enrollment,
        email,
        token: replacement,
        username: "OtherPlayer",
      })
    ).status,
  ).toBe(201);
  const attempts = [];
  for (let i = 0; i < 5; i++) {
    attempts.push(
      await request("/auth/register/request", "POST", {
        email: "bounded@example.com",
      }),
    );
  }
  expect(attempts.at(-1)?.status).toBe(429);
  expect(await mailCount("bounded@example.com", "activation")).toBeLessThan(5);
});

it("bounds activation sends across recipients while keeping verified recovery available", async () => {
  const user = await register("RecoveryCapacity");
  const known = await request("/auth/register/request", "POST", {
    email: user.account.email,
  });
  expect(known.status).toBe(202);
  expect(await mailCount(user.account.email, "activation")).toBe(1);
  expect(
    await env.DB.prepare(
      "SELECT COUNT(*) AS count FROM activation_mail_budget",
    ).first("count"),
  ).toBe(2);
  await env.DB.prepare(
    "WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<57) INSERT INTO activation_mail_budget(sent_at) SELECT unixepoch() FROM n",
  ).run();
  const last = await Promise.all(
    ["first@example.com", "second@example.com"].map((email) =>
      request("/auth/register/request", "POST", { email }),
    ),
  );
  expect(last.map((response) => response.status).sort()).toEqual([202, 429]);
  expect(
    [
      await mailCount("first@example.com", "activation"),
      await mailCount("second@example.com", "activation"),
    ].sort(),
  ).toEqual([0, 1]);
  const response = await request("/auth/register/request", "POST", {
    email: user.account.email,
  });
  expect(response.status).toBe(429);
  expect(Number(response.headers.get("Retry-After"))).toBeGreaterThan(0);
  expect((await requestRecovery(user.account.email)).status).toBe(202);
  expect(await mailCount(user.account.email, "recovery")).toBe(1);
});

it("reserves recovery capacity after authenticated email changes use their daily allowance", async () => {
  const first = await register("ChangeCapacityOne");
  const second = await register("ChangeCapacityTwo");
  await env.DB.prepare(
    "WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<9) INSERT INTO email_change_mail_budget(user_id,sent_at) SELECT 'previous-player-'||i, unixepoch() FROM n",
  ).run();
  const addresses = ["one-change@example.com", "two-change@example.com"];
  const attempts = await Promise.all([
    requestAddress(first, addresses[0]),
    requestAddress(second, addresses[1]),
  ]);
  expect(attempts.map((response) => response.status).sort()).toEqual([
    202, 429,
  ]);
  expect(
    [
      await mailCount(addresses[0], "confirm-email"),
      await mailCount(addresses[1], "confirm-email"),
    ].sort(),
  ).toEqual([0, 1]);
  const full = await requestAddress(first, second.account.email);
  expect(full.status).toBe(429);
  expect(Number(full.headers.get("Retry-After"))).toBeGreaterThan(0);
  expect(await mailCount(second.account.email, "confirm-email")).toBe(0);
  expect((await requestRecovery(second.account.email)).status).toBe(202);
  expect(await mailCount(second.account.email, "recovery")).toBe(1);
});

it.each([
  [undefined, 10],
  ["2", 2],
] as const)(
  "reserves the final recovery slot once and restores it after 24 hours (setting %s)",
  async (setting, limit) => {
    const first = await register("RecoveryOne");
    const second = await register("RecoveryTwo");
    const addresses = [first.account.email, second.account.email];
    await env.DB.prepare(
      `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i < ?)
     INSERT INTO recovery_mail_budget(user_id, sent_at) SELECT 'previous-player-' || i, unixepoch() FROM n`,
    )
      .bind(limit - 1)
      .run();
    await Promise.all(
      addresses.map((email) => expectRecoveryAccepted(email, setting)),
    );
    await expectRecoveryAccepted("unknown@example.com", setting);
    const counts = await Promise.all(
      addresses.map((email) => mailCount(email, "recovery")),
    );
    expect([...counts].sort()).toEqual([0, 1]);
    expect(
      await env.DB.prepare(
        "SELECT COUNT(*) FROM account_email_challenges WHERE kind = 'recovery'",
      ).first("COUNT(*)"),
    ).toBe(1);
    expect(
      await env.DB.prepare("SELECT COUNT(*) FROM recovery_mail_budget").first(
        "COUNT(*)",
      ),
    ).toBe(limit);

    const waiting = addresses[counts.indexOf(0)];
    await expectRecoveryAccepted(waiting, setting);
    expect(await mailCount(waiting, "recovery")).toBe(0);
    await env.DB.prepare(
      "UPDATE recovery_mail_budget SET sent_at = unixepoch() - 86401 WHERE source_key IS NOT NULL",
    ).run();
    await expectRecoveryAccepted(waiting, setting);
    expect(await mailCount(waiting, "recovery")).toBe(1);
  },
);

it("reserves recovery capacity for other sources regardless of which requests produce mail", async () => {
  const owner = await register("RecoverySharedSource");
  await expectRecoveryAccepted("unregistered@example.com");
  await expectRecoveryAccepted(owner.account.email);
  await expectRecoveryAccepted("another@example.com");
  await expectRecoveryAccepted(owner.account.email);
  expect(await mailCount(owner.account.email, "recovery")).toBe(1);
  expect(
    await env.DB.prepare(
      "SELECT COUNT(*) FROM recovery_mail_budget WHERE source_key = ?",
    )
      .bind(await sha256("email:recovery:ip:local"))
      .first("COUNT(*)"),
  ).toBe(3);
});

it("preserves a recovery link when the daily account allowance fills and keeps the allowance spent after reset", async () => {
  const owner = await register("RecoveryAllowance");
  const email = owner.account.email;
  for (let count = 0; count < 3; count++) await expectRecoveryAccepted(email);
  const token = await emailToken(email, "recovery");
  await env.DB.prepare(
    "UPDATE recovery_mail_budget SET source_key = ? WHERE user_id = ?",
  )
    .bind(await sha256("previous synthetic source"), owner.account.id)
    .run();
  await env.DB.prepare("UPDATE rate_limits SET reset_at = 0 WHERE key = ?")
    .bind(await sha256(`email:recovery:target:${email}`))
    .run();
  await expectRecoveryAccepted(email);
  expect(await mailCount(email, "recovery")).toBe(3);
  expect(
    await env.DB.prepare(
      "SELECT COUNT(*) FROM recovery_mail_budget WHERE user_id IS NULL",
    ).first("COUNT(*)"),
  ).toBe(1);
  expect((await resetPassword(token)).status).toBe(200);
  await expectRecoveryAccepted(email);
  expect(await mailCount(email, "recovery")).toBe(3);
  expect(
    await env.DB.prepare(
      "SELECT COUNT(*) FROM account_email_challenges WHERE kind = 'recovery'",
    ).first("COUNT(*)"),
  ).toBe(0);
});

it("preserves legacy sign-in and enables recovery only after the player verifies their address", async () => {
  const id = await legacyPlayer("Legacy.Player");
  const email = "legacy.player@example.com";
  const user = await login(email);
  expect(user.account).toMatchObject({ id, emailVerified: false });
  for (const address of [email, "unknown@example.com"]) {
    const response = await requestRecovery(address);
    expect(response.status).toBe(202);
    expect(await response.json()).toEqual({});
    expect(await mailCount(address, "recovery")).toBe(0);
  }
  expect(
    await env.DB.prepare(
      "SELECT COUNT(*) FROM recovery_mail_budget WHERE user_id IS NULL",
    ).first("COUNT(*)"),
  ).toBe(2);
  expect((await requestAddress(user, email, "wrong passphrase")).status).toBe(
    401,
  );
  expect((await requestAddress({ ...user, csrf: "" }, email)).status).toBe(403);
  expect(await mailCount(email, "confirm-email")).toBe(0);
  expect((await requestAddress(user, email)).ok).toBe(true);
  const confirmation = await env.DB.prepare(
    "SELECT body FROM local_email_outbox WHERE recipient = ? AND kind = 'confirm-email'",
  )
    .bind(email)
    .first<string>("body");
  expect(confirmation).toContain("Legacy[.]Player");
  expect(confirmation).not.toContain(user.account.username);
  const confirm = await emailToken(email, "confirm-email");
  expect((await confirmAddress(confirm)).status).toBe(200);
  expect((await confirmAddress(confirm)).status).toBe(400);
  expect((await login(email)).account).toMatchObject({
    id,
    emailVerified: true,
  });
  expect((await requestRecovery(email)).status).toBe(202);
  expect(await mailCount(email, "recovery")).toBe(1);
});

it("resets a verified password once and revokes existing sessions and sibling links", async () => {
  const owner = await register("RecoveryPlayer");
  const secondSession = await login(owner.account.email);
  await requestRecovery(owner.account.email);
  const older = await emailToken(owner.account.email, "recovery");
  await requestRecovery(owner.account.email);
  const latest = await emailToken(owner.account.email, "recovery");
  expect(latest).not.toBe(older);
  expect((await confirmAddress(latest)).status).toBe(400);
  const resets = await Promise.all([
    resetPassword(latest),
    resetPassword(latest),
  ]);
  expect(resets.map((r) => r.status).sort()).toEqual([200, 400]);
  expect((await resetPassword(older)).status).toBe(400);
  expect(await mailCount(owner.account.email, "password-reset")).toBe(1);
  for (const session of [owner, secondSession]) {
    expect(
      (
        await (
          await request("/auth/me", "GET", undefined, session)
        ).json<AuthResponse>()
      ).account,
    ).toBeNull();
  }
  expect(
    (
      await request("/auth/login", "POST", {
        identifier: owner.account.email,
        password,
      })
    ).status,
  ).toBe(401);
  expect(
    (await login(owner.account.email, replacementPassword)).account.id,
  ).toBe(owner.account.id);
});

it("switches the recovery address only after confirmation and invalidates prior challenges", async () => {
  const user = await register("AddressPlayer");
  const old = user.account.email;
  const corrected = "corrected@example.com";
  await requestRecovery(old);
  const recovery = await emailToken(old, "recovery");
  await requestAddress(user, "mistype@example.com");
  const stale = await emailToken("mistype@example.com", "confirm-email");
  await requestAddress(user, corrected);
  const valid = await emailToken(corrected, "confirm-email");
  expect((await confirmAddress(stale)).status).toBe(400);
  const secondSession = await login(old);
  expect(secondSession.account.email).toBe(old);
  await requestRecovery(corrected);
  expect(await mailCount(corrected, "recovery")).toBe(0);
  expect((await confirmAddress(valid)).status).toBe(200);
  expect(
    (
      await (
        await request("/auth/me", "GET", undefined, user)
      ).json<AuthResponse>()
    ).account,
  ).toMatchObject({ email: corrected, emailVerified: true });
  expect(
    (
      await (
        await request("/auth/me", "GET", undefined, secondSession)
      ).json<AuthResponse>()
    ).account,
  ).toBeNull();
  expect((await resetPassword(recovery)).status).toBe(400);
  expect(await mailCount(old, "email-changed")).toBe(1);
  expect((await login(corrected)).account).toMatchObject({
    id: user.account.id,
    emailVerified: true,
  });
  expect(
    (await request("/auth/login", "POST", { identifier: old, password }))
      .status,
  ).toBe(401);
});

it("preserves both accounts when a requested replacement address is registered before confirmation", async () => {
  const user = await register("OriginalPlayer");
  const claimed = "laterplayer@example.com";
  await requestAddress(user, claimed);
  const pending = await emailToken(claimed, "confirm-email");
  const owner = await register("LaterPlayer");
  expect((await confirmAddress(pending)).status).toBe(400);
  expect((await login(claimed)).account.id).toBe(owner.account.id);
  expect((await login(user.account.email)).account.id).toBe(user.account.id);
  expect(await mailCount(user.account.email, "email-changed")).toBe(0);
  const other = "unclaimed@example.com";
  await requestAddress(user, other);
  const superseded = await emailToken(other, "confirm-email");
  expect((await requestAddress(user, claimed)).status).toBe(202);
  expect(await mailCount(claimed, "confirm-email")).toBe(1);
  expect((await confirmAddress(superseded)).status).toBe(400);
  expect((await requestAddress(user, "fourth-change@example.com")).status).toBe(
    429,
  );
  expect(await mailCount("fourth-change@example.com", "confirm-email")).toBe(0);
});

it("retires an address change when its initiating session ends and rejects recovery after a ban", async () => {
  const user = await register("RetiredPlayer");
  await requestAddress(user, "pending@example.com");
  const pending = await emailToken("pending@example.com", "confirm-email");
  await request("/auth/logout", "POST", {}, user);
  expect((await confirmAddress(pending)).status).toBe(400);
  await requestRecovery(user.account.email);
  const recovery = await emailToken(user.account.email, "recovery");
  const moderator = await register("MailModerator");
  await env.DB.prepare("UPDATE users SET is_admin = 1 WHERE id = ?")
    .bind(moderator.account.id)
    .run();
  expect(
    (
      await request(
        `/admin/users/${user.account.id}/ban`,
        "POST",
        { reason: "Synthetic moderation decision" },
        moderator,
      )
    ).status,
  ).toBe(200);
  expect((await resetPassword(recovery)).status).toBe(400);
  expect((await requestRecovery(user.account.email)).status).toBe(202);
  expect(await mailCount(user.account.email, "recovery")).toBe(1);
});
