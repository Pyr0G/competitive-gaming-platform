import { describe, expect, it } from "vitest";
import { env } from "cloudflare:workers";
import { SELF } from "cloudflare:test";
import {
  applyD1Migrations,
  createExecutionContext,
  reset,
  waitOnExecutionContext,
} from "cloudflare:test";
import app from "../worker/index";
import { sha256 } from "../worker/core";
import type {
  Account,
  AdminAction,
  AdminPostsResponse,
  AdminUser,
  AuthResponse,
  Message,
  Player,
  PlayerResponse,
  Post,
  PostsResponse,
  Report,
  SearchResponse,
  SyncResponse,
  TeamDetails,
  TeamSummary,
  TeamsResponse,
  UnreadConversationsResponse,
} from "../shared/contracts";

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

async function approveTeam(teamId: string) {
  await env.DB.prepare("UPDATE teams SET status = 'approved' WHERE id = ?")
    .bind(teamId)
    .run();
}

async function grantAdmin(client: Client) {
  await env.DB.prepare("UPDATE users SET is_admin = 1 WHERE id = ?")
    .bind(client.account.id)
    .run();
}

async function openConversation(a: Client, b: Client) {
  const response = await request(
    "/conversations",
    "POST",
    { playerId: b.account.id },
    a,
  );
  expect([200, 201]).toContain(response.status);
  return ((await response.json()) as { conversationId: string }).conversationId;
}

async function send(
  client: Client,
  conversationId: string,
  body = "Hello from a synthetic account",
  clientId = crypto.randomUUID(),
) {
  const response = await request(
    `/conversations/${conversationId}/messages`,
    "POST",
    { body, clientId },
    client,
  );
  expect([200, 201]).toContain(response.status);
  return ((await response.json()) as { message: Message }).message;
}

async function seedInboxPeers(ownerId: string, from: number, to: number) {
  await env.DB.prepare(
    "WITH RECURSIVE x(n) AS (SELECT CAST(?1 AS INTEGER) UNION ALL SELECT n+1 FROM x WHERE n < ?2) INSERT INTO users(id,username,username_key,email,email_key,password_hash) SELECT printf('00000000-0000-4000-8000-%012d',n),'InboxPeer'||n,'inboxpeer'||n,'peer'||n||'@example.com','peer'||n||'@example.com','synthetic' FROM x",
  )
    .bind(from, to)
    .run();
  await env.DB.prepare(
    "WITH RECURSIVE x(n) AS (SELECT ?1 UNION ALL SELECT n+1 FROM x WHERE n < ?2) INSERT INTO conversations(id,user_low,user_high) SELECT printf('10000000-0000-4000-8000-%012d',n),MIN(printf('00000000-0000-4000-8000-%012d',n),?3),MAX(printf('00000000-0000-4000-8000-%012d',n),?3) FROM x",
  )
    .bind(from, to, ownerId)
    .run();
}

describe("accounts and public boundaries", () => {
  it("creates an active account with a hashed password and an HttpOnly session", async () => {
    const user = await register("PlayerOne");
    const row = await env.DB.prepare(
      "SELECT password_hash, is_admin FROM users WHERE id = ?",
    )
      .bind(user.account.id)
      .first<{ password_hash: string; is_admin: number }>();
    expect(row!.password_hash).toMatch(/^scrypt\$/);
    expect(row!.password_hash).not.toContain(password);
    expect(row!.is_admin).toBe(0);
    const response = await request("/auth/me", "GET", undefined, user);
    const me = (await response.json()) as AuthResponse;
    expect(me.account?.id).toBe(user.account.id);
    expect(me.localDev).toBe(true);
    const session = await env.DB.prepare(
      "SELECT token_hash FROM sessions WHERE user_id = ?",
    )
      .bind(user.account.id)
      .first<{ token_hash: string }>();
    expect(session!.token_hash).not.toBe(user.cookie.split("=")[1]);
    const signedIn = await request("/auth/login", "POST", {
      identifier: "playerone@example.com",
      password,
    });
    expect(signedIn.status).toBe(200);
    expect((await signedIn.json<AuthResponse>()).localDev).toBe(true);
    expect(signedIn.headers.get("set-cookie")).toMatch(/HttpOnly/i);
    expect(signedIn.headers.get("set-cookie")).toMatch(/SameSite=Lax/i);
  });

  it("rejects a login by an old email when an address change completes during password verification", async () => {
    const user = await register("EmailPlayer");
    const email = "updated@example.com";
    const change = await request(
      "/account/email/request",
      "POST",
      { email, currentPassword: password },
      user,
    );
    expect(change.status).toBe(202);
    const token = await emailToken(email, "confirm-email");
    const hasher = env.PASSWORD_HASHER.getByName("passwords");
    const verifyingHasher = {
      getByName: () => ({
        async verify(candidate: string, hash: string) {
          const valid = await hasher.verify(candidate, hash);
          const confirmed = await request("/account/email/confirm", "POST", {
            token,
          });
          expect(confirmed.status).toBe(200);
          return valid;
        },
      }),
    } as unknown as typeof env.PASSWORD_HASHER;
    const ctx = createExecutionContext();
    const response = await app.fetch(
      new Request(`${origin}/api/auth/login`, {
        method: "POST",
        headers: { Origin: origin, "Content-Type": "application/json" },
        body: JSON.stringify({ identifier: user.account.email, password }),
      }),
      { ...env, PASSWORD_HASHER: verifyingHasher },
      ctx,
    );
    await waitOnExecutionContext(ctx);
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({
      error: { code: "INVALID_CREDENTIALS" },
    });
    expect(response.headers.has("set-cookie")).toBe(false);
    expect(
      await env.DB.prepare(
        "SELECT COUNT(*) AS count FROM sessions WHERE user_id = ?",
      )
        .bind(user.account.id)
        .first<number>("count"),
    ).toBe(1);
    expect((await login(email)).account.id).toBe(user.account.id);
  });

  it("accepts Unicode usernames, preserves Unicode passwords and normalizes identifier uniqueness", async () => {
    const response = await request("/auth/register", "POST", {
      username: "Łukasz",
      token: await activationToken("unicode@example.com"),
      email: "unicode@example.com",
      password: "Zażółć gęślą jaźń 12345",
      passwordConfirmation: "Zażółć gęślą jaźń 12345",
    });
    expect(response.status).toBe(201);
    const signedIn = await login("łukasz", "Zażółć gęślą jaźń 12345");
    expect(signedIn.account.username).toBe("Łukasz");
    const duplicate = await request("/auth/register", "POST", {
      username: "ŁUKASZ",
      token: await activationToken("other@example.com"),
      email: "other@example.com",
      password,
      passwordConfirmation: password,
    });
    expect(duplicate.status).toBe(409);
  });

  it("rejects mismatches, short passwords and privileged registration fields", async () => {
    const base = {
      username: "PlayerOne",
      token: await activationToken("player@example.com"),
      email: "player@example.com",
      password,
      passwordConfirmation: password,
    };
    for (const change of [
      { passwordConfirmation: "different" },
      { password: "Seven7!", passwordConfirmation: "Seven7!" },
      { isAdmin: true },
    ]) {
      expect(
        (await request("/auth/register", "POST", { ...base, ...change }))
          .status,
      ).toBe(400);
    }
    expect(
      (await env.DB.prepare("SELECT COUNT(*) AS count FROM users").first<{
        count: number;
      }>())!.count,
    ).toBe(0);
  });

  it("accepts an eight-character password and authenticates with it", async () => {
    const user = await register("EightPlayer", "Eight42!");
    const signedIn = await login("EightPlayer", "Eight42!");
    expect(signedIn.account.id).toBe(user.account.id);
  });

  it("rejects cross-origin writes and missing CSRF tokens", async () => {
    const user = await register("PlayerOne");
    const update = {
      username: "PlayerOne",
      bio: "A short bio",
      language: "pl",
      locale: "pl-PL",
      timeZone: "Europe/Warsaw",
    };
    expect(
      (
        await request("/account", "PATCH", update, user, {
          Origin: "https://example.net",
        })
      ).status,
    ).toBe(403);
    const withoutCsrf = await SELF.fetch(`${origin}/api/account`, {
      method: "PATCH",
      headers: {
        Origin: origin,
        Cookie: user.cookie,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(update),
    });
    expect(withoutCsrf.status).toBe(403);
    expect(
      (await request("/account", "PATCH", { ...update, isAdmin: true }, user))
        .status,
    ).toBe(400);
  });

  it("edits core settings while public search and profiles omit private fields", async () => {
    const user = await register("PlayerOne");
    const response = await request(
      "/account",
      "PATCH",
      {
        username: "NowyGracz",
        bio: "<script>alert(1)</script>",
        language: "pl",
        locale: "pl-PL",
        timeZone: "Europe/Warsaw",
      },
      user,
    );
    expect(response.status).toBe(200);
    const profile = await request(`/players/${user.account.id}`);
    const publicBody = (await profile.json()) as { player: Player };
    expect(publicBody.player.username).toBe("NowyGracz");
    expect(Object.keys(publicBody.player).sort()).toEqual([
      "bio",
      "createdAt",
      "id",
      "username",
    ]);
    const found = (await (
      await request("/search?q=nowy", "GET", undefined, user)
    ).json()) as SearchResponse;
    expect(found.players.map((p) => p.id)).toEqual([user.account.id]);
    expect(
      found.categories.filter((c) => c.available).map((c) => c.type),
    ).toEqual(["players", "teams"]);
    expect(found.teams).toEqual([]);
    expect(JSON.stringify(found)).not.toContain(user.account.email);
    const literal = (await (
      await request("/search?q=%25_", "GET", undefined, user)
    ).json()) as SearchResponse;
    expect(literal.players).toEqual([]);
  });

  it("saves self-declared gaming details and shows them on the public profile", async () => {
    const user = await register("GamingPlayer");
    expect(user.account.gaming).toEqual({
      role: null,
      availability: [],
      languages: [],
    });
    const empty = (await (
      await request(`/players/${user.account.id}`)
    ).json()) as PlayerResponse;
    expect(empty.gaming.availability).toEqual([]);
    expect(empty.faceit).toBeNull();
    const response = await request(
      "/account/gaming",
      "PUT",
      {
        role: "awp",
        availability: ["weekends", "evenings"],
        languages: ["pl", "en"],
      },
      user,
    );
    expect(response.status).toBe(200);
    const saved = (await response.json()) as { account: Account };
    expect(saved.account.gaming).toEqual({
      role: "awp",
      availability: ["evenings", "weekends"],
      languages: ["en", "pl"],
    });
    expect(saved.account.language).toBe("en");
    const profile = (await (
      await request(`/players/${user.account.id}`)
    ).json()) as PlayerResponse;
    expect(profile.gaming).toEqual(saved.account.gaming);
    expect(Object.keys(profile.player).sort()).toEqual([
      "bio",
      "createdAt",
      "id",
      "username",
    ]);
    expect(JSON.stringify(profile)).not.toContain(user.account.email);
    const me = (await (
      await request("/auth/me", "GET", undefined, user)
    ).json()) as AuthResponse;
    expect(me.account?.gaming).toEqual(saved.account.gaming);
    const cleared = await request(
      "/account/gaming",
      "PUT",
      { role: null, availability: [], languages: [] },
      user,
    );
    expect(
      ((await cleared.json()) as { account: Account }).account.gaming,
    ).toEqual({ role: null, availability: [], languages: [] });
  });

  it("rejects invalid gaming details and unauthorized gaming updates", async () => {
    const user = await register("StrictGamer");
    const valid = {
      role: "igl",
      availability: ["daytime"],
      languages: ["de"],
    };
    for (const invalid of [
      { ...valid, role: "sniper" },
      { ...valid, level: 5 },
      { ...valid, availability: ["evenings", "evenings"] },
      { ...valid, availability: ["always"] },
      { ...valid, languages: ["en", "pl", "de", "fr", "es", "it"] },
      { ...valid, languages: ["xx"] },
      { ...valid, isAdmin: true },
      { role: "igl" },
    ]) {
      expect(
        (await request("/account/gaming", "PUT", invalid, user)).status,
      ).toBe(400);
    }
    expect((await request("/account/gaming", "PUT", valid)).status).toBe(401);
    const withoutCsrf = await SELF.fetch(`${origin}/api/account/gaming`, {
      method: "PUT",
      headers: {
        Origin: origin,
        Cookie: user.cookie,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(valid),
    });
    expect(withoutCsrf.status).toBe(403);
    expect(
      (
        await request("/account/gaming", "PUT", valid, user, {
          Origin: "https://example.net",
        })
      ).status,
    ).toBe(403);
    const row = await env.DB.prepare(
      "SELECT game_role, availability, spoken_languages FROM users WHERE id = ?",
    )
      .bind(user.account.id)
      .first();
    expect(row).toEqual({
      game_role: null,
      availability: "[]",
      spoken_languages: "[]",
    });
    await env.DB.prepare("UPDATE users SET banned_at = ? WHERE id = ?")
      .bind(new Date().toISOString(), user.account.id)
      .run();
    expect((await request("/account/gaming", "PUT", valid, user)).status).toBe(
      401,
    );
  });

  it("enforces gaming profile constraints in storage", async () => {
    const user = await register("StoredGamer");
    for (const statement of [
      "UPDATE users SET game_role = 'sniper' WHERE id = ?",
      "UPDATE users SET availability = 'evenings' WHERE id = ?",
      "UPDATE users SET spoken_languages = '{}' WHERE id = ?",
    ]) {
      await expect(
        env.DB.prepare(statement).bind(user.account.id).run(),
      ).rejects.toThrow();
    }
  });

  it("searches long Unicode terms and treats SQL pattern characters literally", async () => {
    const username = "界".repeat(20);
    const user = await register("UnicodePlayer");
    expect(
      (
        await request(
          "/account",
          "PATCH",
          {
            username,
            bio: "",
            language: "en",
            locale: "en-GB",
            timeZone: "UTC",
          },
          user,
        )
      ).status,
    ).toBe(200);
    for (const query of [
      username,
      "a".repeat(64),
      "界".repeat(64),
      "%_",
      "__",
      "\\\\",
    ]) {
      const response = await request(
        `/search?q=${encodeURIComponent(query)}`,
        "GET",
        undefined,
        user,
      );
      expect(response.status).toBe(200);
      const result = (await response.json()) as SearchResponse;
      expect(result.players.map((player) => player.id)).toEqual(
        query === username ? [user.account.id] : [],
      );
    }
    expect(
      (await request(`/search?q=${"a".repeat(65)}`, "GET", undefined, user))
        .status,
    ).toBe(400);
    const cursor = Buffer.from(
      JSON.stringify({ key: "", id: crypto.randomUUID() }),
    ).toString("base64url");
    const response = await request(
      `/search?q=${encodeURIComponent(username)}&cursor=${cursor}`,
      "GET",
      undefined,
      user,
    );
    expect(response.status).toBe(200);
    expect(
      ((await response.json()) as SearchResponse).players.map(
        (player) => player.id,
      ),
    ).toEqual([user.account.id]);
  });

  it("invalidates existing sessions after password change and logout", async () => {
    const first = await register("PlayerOne");
    const second = await login("PlayerOne");
    const nextPassword = "Next123!";
    expect(
      (
        await request(
          "/account/password",
          "POST",
          {
            currentPassword: password,
            password: "Seven7!",
            passwordConfirmation: "Seven7!",
          },
          first,
        )
      ).status,
    ).toBe(400);
    expect(
      (
        await request(
          "/account/password",
          "POST",
          {
            currentPassword: password,
            password: nextPassword,
            passwordConfirmation: nextPassword,
          },
          first,
        )
      ).status,
    ).toBe(200);
    for (const old of [first, second]) {
      expect(
        (
          (await (
            await request("/auth/me", "GET", undefined, old)
          ).json()) as AuthResponse
        ).account,
      ).toBeNull();
    }
    expect(
      (
        await request("/auth/login", "POST", {
          identifier: "PlayerOne",
          password,
        })
      ).status,
    ).toBe(401);
    const current = await login("PlayerOne", nextPassword);
    expect((await request("/auth/logout", "POST", {}, current)).status).toBe(
      200,
    );
    expect(
      (
        (await (
          await request("/auth/me", "GET", undefined, current)
        ).json()) as AuthResponse
      ).account,
    ).toBeNull();
  });

  it("returns generic authentication failures and persists throttles in SQLite", async () => {
    for (let i = 0; i < 30; i++) {
      const response = await request("/auth/login", "POST", {
        identifier: "missing",
        password,
      });
      if (response.status === 429) {
        expect(response.headers.get("retry-after")).not.toBeNull();
        const limits = await env.DB.prepare(
          "SELECT COUNT(*) AS count FROM rate_limits",
        ).first<{ count: number }>();
        expect(limits!.count).toBeGreaterThan(0);
        return;
      }
      expect(response.status).toBe(401);
    }
    throw new Error("Authentication was not throttled");
  });

  it("handles duplicate email requests privately and rejects oversized or non-JSON input", async () => {
    await register("PlayerOne");
    const duplicate = await request("/auth/register/request", "POST", {
      email: "PLAYERONE@example.com",
    });
    expect(duplicate.status).toBe(202);
    expect(await duplicate.json()).toEqual({});
    expect(
      await env.DB.prepare(
        "SELECT COUNT(*) AS count FROM local_email_outbox WHERE kind = 'activation'",
      ).first("count"),
    ).toBe(1);
    const oversized = await request("/auth/login", "POST", {
      identifier: "x".repeat(17000),
      password,
    });
    expect(oversized.status).toBe(413);
    const mediaType = await SELF.fetch(`${origin}/api/auth/login`, {
      method: "POST",
      headers: { Origin: origin, "Content-Type": "text/plain" },
      body: "{}",
    });
    expect(mediaType.status).toBe(415);
  });

  it("fails closed when the password service is unavailable or production is unconfigured", async () => {
    const ctx = createExecutionContext();
    const failedHasher = {
      getByName: () => {
        throw new Error("Synthetic service failure");
      },
    } as unknown as typeof env.PASSWORD_HASHER;
    const response = await app.fetch(
      new Request(`${origin}/api/auth/register`, {
        method: "POST",
        headers: { Origin: origin, "Content-Type": "application/json" },
        body: JSON.stringify({
          username: "PlayerOne",
          token: await activationToken("player@example.com"),
          email: "player@example.com",
          password,
          passwordConfirmation: password,
        }),
      }),
      { ...env, PASSWORD_HASHER: failedHasher },
      ctx,
    );
    expect(response.status).toBe(503);
    expect(await response.text()).not.toContain("Synthetic");
    expect(
      (await env.DB.prepare("SELECT COUNT(*) AS count FROM users").first<{
        count: number;
      }>())!.count,
    ).toBe(0);
    const unconfigured = await app.fetch(
      new Request("https://cgp.example.com/api/auth/me"),
      { ...env, LOCAL_DEV: undefined, APP_ORIGIN: undefined },
      ctx,
    );
    expect(unconfigured.status).toBe(503);
    await waitOnExecutionContext(ctx);
  });

  it("uses secure host-only session cookies and strict headers with an explicit HTTPS origin", async () => {
    const productionOrigin = "https://cgp.example.com";
    const ctx = createExecutionContext();
    const response = await app.fetch(
      new Request(`${productionOrigin}/api/auth/register`, {
        method: "POST",
        headers: {
          Origin: productionOrigin,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          username: "PlayerOne",
          token: await activationToken("player@example.com"),
          email: "player@example.com",
          password,
          passwordConfirmation: password,
        }),
      }),
      { ...env, LOCAL_DEV: undefined, APP_ORIGIN: productionOrigin },
      ctx,
    );
    expect(response.status).toBe(201);
    expect((await response.json<AuthResponse>()).localDev).toBe(false);
    const cookie = response.headers.get("set-cookie")!;
    expect(cookie).toMatch(/^__Host-cgp_session=/);
    expect(cookie).toMatch(/; Secure/i);
    expect(cookie).not.toMatch(/Domain=/i);
    expect(response.headers.get("content-security-policy")).not.toContain(
      "unsafe-inline",
    );
    expect(response.headers.get("strict-transport-security")).toBe(
      "max-age=31536000",
    );
    expect(response.headers.get("cache-control")).toBe("no-store");
    await waitOnExecutionContext(ctx);
  });
});

describe("static asset security", () => {
  it("applies document security headers to raw asset-binding responses", async () => {
    const ctx = createExecutionContext();
    const assets = {
      fetch: async () =>
        new Response("<!doctype html><title>CGP</title>", {
          headers: { "Content-Type": "text/html" },
        }),
    } as unknown as Fetcher;
    const response = await app.fetch(
      new Request("https://cgp.example.com/"),
      {
        ...env,
        LOCAL_DEV: undefined,
        APP_ORIGIN: "https://cgp.example.com",
        ASSETS: assets,
      },
      ctx,
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("content-security-policy")).toContain(
      "frame-ancestors 'none'",
    );
    expect(response.headers.get("content-security-policy")).not.toContain(
      "unsafe-inline",
    );
    expect(response.headers.get("x-frame-options")).toBe("DENY");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    await waitOnExecutionContext(ctx);
  });
});

describe("search indexing", () => {
  const productionOrigin = "https://cgp.example.com";
  const productionEnv = {
    ...env,
    LOCAL_DEV: undefined,
    APP_ORIGIN: productionOrigin,
  };

  it("serves crawler files directly with URLs from the configured origin", async () => {
    const ctx = createExecutionContext();
    const assets = {
      fetch: async () =>
        new Response("Unexpected SPA fallback", { status: 500 }),
    } as unknown as Fetcher;
    const configuration = { ...productionEnv, ASSETS: assets };
    const fetchDocument = (path: string) =>
      app.fetch(
        new Request(`https://other.example.com${path}`),
        configuration,
        ctx,
      );

    const robots = await fetchDocument("/robots.txt");
    expect(robots.status).toBe(200);
    expect(robots.headers.get("content-type")).toMatch(/^text\/plain\b/);
    expect(await robots.text()).toBe(
      `User-agent: *\nAllow: /\n\nSitemap: ${productionOrigin}/sitemap.xml\n`,
    );

    const sitemap = await fetchDocument("/sitemap.xml");
    expect(sitemap.status).toBe(200);
    expect(sitemap.headers.get("content-type")).toMatch(/^application\/xml\b/);
    const xml = await sitemap.text();
    expect(xml).toContain(
      '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    );
    expect(
      [...xml.matchAll(/<loc>(.*?)<\/loc>/g)].map((match) => match[1]),
    ).toEqual([`${productionOrigin}/`, `${productionOrigin}/guide`]);
    await waitOnExecutionContext(ctx);
  });

  it.each([
    ["/robots.txt", /^text\/plain\b/],
    ["/sitemap.xml", /^application\/xml\b/],
  ])("supports HEAD for %s", async (path, contentType) => {
    const response = await SELF.fetch(`${origin}${path}`, { method: "HEAD" });
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toMatch(contentType);
    expect(await response.text()).toBe("");
  });

  it.each([
    ["/login", "GET", "noindex"],
    ["/LOGIN/?from=home", "GET", "noindex"],
    ["/%6Cogin", "HEAD", "noindex"],
    ["/", "GET", null],
    ["/guide", "GET", null],
    ["/register", "GET", null],
    ["/brand/favicon.png", "GET", null],
  ])(
    "sets the appropriate indexing header for %s (%s)",
    async (path, method, robots) => {
      const ctx = createExecutionContext();
      const assets = {
        fetch: async () =>
          new Response("Asset response", {
            headers: {
              "Content-Type": "text/html",
              ETag: '"asset"',
            },
          }),
      } as unknown as Fetcher;
      const response = await app.fetch(
        new Request(`${productionOrigin}${path}`, { method }),
        { ...productionEnv, ASSETS: assets },
        ctx,
      );
      expect(response.status).toBe(200);
      expect(response.headers.get("x-robots-tag")).toBe(robots);
      expect(response.headers.get("x-content-type-options")).toBe("nosniff");
      expect(response.headers.get("etag")).toBe('"asset"');
      expect(await response.text()).toBe(
        method === "HEAD" ? "" : "Asset response",
      );
      await waitOnExecutionContext(ctx);
    },
  );
});

describe("private conversations and moderation", () => {
  it("limits synchronization per account across sessions without affecting another account", async () => {
    const a = await register("PlayerOne");
    const b = await register("PlayerTwo");
    for (let i = 0; i < 60; i++)
      expect((await request("/sync", "GET", undefined, a)).status).toBe(200);
    const retry = await request("/sync", "GET", undefined, a);
    expect(retry.status).toBe(429);
    expect(Number(retry.headers.get("retry-after"))).toBeGreaterThan(0);
    const anotherSession = await login("PlayerOne");
    expect(
      (await request("/sync", "GET", undefined, anotherSession)).status,
    ).toBe(429);
    expect((await request("/sync", "GET", undefined, b)).status).toBe(200);
  });

  it("backfills inbox state while preserving existing messages and read positions", async () => {
    await reset();
    await applyD1Migrations(env.DB, env.TEST_MIGRATIONS.slice(0, 1));
    const aId = await legacyPlayer("PlayerOne");
    const bId = await legacyPlayer("PlayerTwo");
    const id = crypto.randomUUID();
    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO conversations (id, user_low, user_high) VALUES (?1, min(?2, ?3), max(?2, ?3))",
      ).bind(id, aId, bId),
      env.DB.prepare(
        "INSERT INTO messages (id, conversation_id, sender_id, body, client_id) VALUES (1, ?1, ?2, 'Read before migration', 'one'), (2, ?1, ?2, 'Unread before migration', 'two')",
      ).bind(id, aId),
      env.DB.prepare(
        "INSERT INTO conversation_reads (user_id, conversation_id, last_message_id) VALUES (?, ?, 1)",
      ).bind(bId, id),
    ]);
    await applyD1Migrations(env.DB, env.TEST_MIGRATIONS.slice(1));
    const a = await login("PlayerOne");
    const b = await login("PlayerTwo");
    const inbox = (await (
      await request(`/sync?conversationId=${id}`, "GET", undefined, b)
    ).json()) as SyncResponse;
    expect(inbox.messages).toHaveLength(2);
    expect(inbox.unreadCount).toBe(1);
    expect(inbox.conversations[0].unreadCount).toBe(1);
    const next = await send(a, id, "Unread after migration");
    expect(
      (
        await request(
          `/conversations/${id}/read`,
          "POST",
          { messageId: next.id },
          b,
        )
      ).status,
    ).toBe(200);
    expect(
      (
        (await (
          await request("/sync", "GET", undefined, b)
        ).json()) as SyncResponse
      ).unreadCount,
    ).toBe(0);
  });

  it("keeps synchronization database reads bounded as unread history grows", async () => {
    const a = await register("PlayerOne");
    const b = await register("PlayerTwo");
    const id = await openConversation(a, b);
    async function seed(from: number, to: number) {
      await env.DB.prepare(
        "WITH RECURSIVE x(n) AS (SELECT ?1 UNION ALL SELECT n+1 FROM x WHERE n < ?2) INSERT INTO messages(conversation_id,sender_id,body,client_id) SELECT ?3,?4,'Synthetic history',CAST(n AS TEXT) FROM x",
      )
        .bind(from, to, id, a.account.id)
        .run();
    }
    async function measure(expectedUnread: number) {
      let rowsRead = 0;
      const db = {
        prepare: (query: string) => env.DB.prepare(query),
        batch: async <T>(statements: D1PreparedStatement[]) => {
          const results = await env.DB.batch<T>(statements);
          rowsRead += results.reduce(
            (sum, result) => sum + result.meta.rows_read,
            0,
          );
          return results;
        },
      } as D1Database;
      const ctx = createExecutionContext();
      const response = await app.fetch(
        new Request(`${origin}/api/sync`, { headers: { Cookie: b.cookie } }),
        { ...env, DB: db },
        ctx,
      );
      expect(response.status).toBe(200);
      const inbox = (await response.json()) as SyncResponse;
      expect(inbox.unreadCount).toBe(expectedUnread);
      expect(inbox.conversations[0].unreadCount).toBe(expectedUnread);
      await waitOnExecutionContext(ctx);
      return rowsRead;
    }
    await seed(1, 100);
    const small = await measure(100);
    await seed(101, 10000);
    const large = await measure(10000);
    expect(large).toBeLessThanOrEqual(small + 10);
    expect(large).toBeLessThan(100);
    await seedInboxPeers(b.account.id, 1, 150);
    const many = await measure(10000);
    await seedInboxPeers(b.account.id, 151, 600);
    const more = await measure(10000);
    expect(more).toBeLessThanOrEqual(many + 10);
    expect(more).toBeLessThan(2000);
    const selected = "10000000-0000-4000-8000-000000000001";
    const outsideRecent = (await (
      await request(`/sync?conversationId=${selected}`, "GET", undefined, b)
    ).json()) as SyncResponse;
    expect(outsideRecent.conversations).toHaveLength(101);
    expect(
      outsideRecent.conversations.some((item) => item.id === selected),
    ).toBe(true);
    expect(outsideRecent.messages).toEqual([]);
    expect(outsideRecent.unreadCount).toBe(10000);
  });

  it("pages unread conversations beyond the recent inbox and opens an older notification", async () => {
    const owner = await register("InboxOwner");
    const other = await register("OtherPlayer");
    await seedInboxPeers(owner.account.id, 1, 125);
    await env.DB.prepare(
      `INSERT INTO messages(conversation_id, sender_id, body, client_id)
       SELECT id,
         CASE WHEN id <= '10000000-0000-4000-8000-000000000023'
           THEN CASE WHEN user_low = ?1 THEN user_high ELSE user_low END ELSE ?1 END,
         'Synthetic message', 'first'
       FROM conversations ORDER BY id`,
    )
      .bind(owner.account.id)
      .run();
    const inbox = (await (
      await request("/sync", "GET", undefined, owner)
    ).json()) as SyncResponse;
    expect(inbox.unreadCount).toBe(23);
    expect(inbox.conversations.every((item) => item.unreadCount === 0)).toBe(
      true,
    );
    async function page(client: Client, before?: number) {
      const path =
        before === undefined
          ? "/conversations/unread"
          : `/conversations/unread?before=${before}`;
      const response = await request(path, "GET", undefined, client);
      expect(response.status).toBe(200);
      return (await response.json()) as UnreadConversationsResponse;
    }
    expect((await page(other)).conversations).toEqual([]);
    const first = await page(owner);
    expect(first.conversations.map((item) => item.username)).toEqual(
      Array.from({ length: 20 }, (_, n) => `InboxPeer${23 - n}`),
    );
    expect(first.conversations[0].preview).toBe("Synthetic message");
    const second = await page(owner, first.nextBefore!);
    expect(second.conversations.map((item) => item.username)).toEqual([
      "InboxPeer3",
      "InboxPeer2",
      "InboxPeer1",
    ]);
    expect(second.nextBefore).toBeNull();
    const id = second.conversations[1].id;
    const selected = (await (
      await request(`/sync?conversationId=${id}`, "GET", undefined, owner)
    ).json()) as SyncResponse;
    expect(
      selected.conversations.find((item) => item.id === id)?.unreadCount,
    ).toBe(1);
    expect(
      (
        await request(
          `/conversations/${id}/read`,
          "POST",
          { messageId: selected.messages[0].id },
          owner,
        )
      ).status,
    ).toBe(200);
    expect(
      (await page(owner, first.nextBefore!)).conversations.map(
        (item) => item.username,
      ),
    ).toEqual(["InboxPeer3", "InboxPeer1"]);
    expect((await request("/auth/logout", "POST", {}, owner)).status).toBe(200);
    expect(
      (
        await request(
          `/conversations/unread?before=${first.nextBefore}`,
          "GET",
          undefined,
          owner,
        )
      ).status,
    ).toBe(401);
  });

  it("maintains exact unread counts during message retries and concurrent reads", async () => {
    const a = await register("PlayerOne");
    const b = await register("PlayerTwo");
    const id = await openConversation(a, b);
    const first = await send(a, id, "First");
    const clientId = crypto.randomUUID();
    const [second] = await Promise.all([
      send(a, id, "Second", clientId),
      send(a, id, "Second", clientId),
    ]);
    const otherDirection = await send(b, id, "Reply");
    await Promise.all([
      request(`/conversations/${id}/read`, "POST", { messageId: first.id }, b),
      request(`/conversations/${id}/read`, "POST", { messageId: second.id }, b),
      send(a, id, "Third"),
    ]);
    const inbox = (await (
      await request("/sync", "GET", undefined, b)
    ).json()) as SyncResponse;
    expect(inbox.unreadCount).toBe(1);
    expect(inbox.conversations[0].unreadCount).toBe(1);
    const senderInbox = (await (
      await request("/sync", "GET", undefined, a)
    ).json()) as SyncResponse;
    expect(senderInbox.unreadCount).toBe(1);
    await request(
      `/conversations/${id}/read`,
      "POST",
      { messageId: otherDirection.id },
      a,
    );
    expect(
      (
        (await (
          await request("/sync", "GET", undefined, a)
        ).json()) as SyncResponse
      ).unreadCount,
    ).toBe(0);
  });

  it("deduplicates concurrent conversation creation and message retries", async () => {
    const a = await register("PlayerOne");
    const b = await register("PlayerTwo");
    const ids = await Promise.all([
      openConversation(a, b),
      openConversation(b, a),
    ]);
    expect(ids[0]).toBe(ids[1]);
    const clientId = crypto.randomUUID();
    const first = await send(a, ids[0], "Hello", clientId);
    const retry = await send(a, ids[0], "Hello", clientId);
    expect(retry.id).toBe(first.id);
    const inbox = (await (
      await request(`/sync?conversationId=${ids[0]}`, "GET", undefined, b)
    ).json()) as SyncResponse;
    expect(inbox.messages).toHaveLength(1);
    expect(inbox.unreadCount).toBe(1);
  });

  it("denies nonparticipants access to messages, sends, reads and reports", async () => {
    const a = await register("PlayerOne");
    const b = await register("PlayerTwo");
    const outsider = await register("Outsider");
    const id = await openConversation(a, b);
    const message = await send(a, id);
    for (const [path, method, body] of [
      [`/conversations/${id}/messages`, "GET", undefined],
      [
        `/conversations/${id}/messages`,
        "POST",
        { body: "Intrusion", clientId: crypto.randomUUID() },
      ],
      [`/conversations/${id}/read`, "POST", { messageId: message.id }],
      [
        "/reports",
        "POST",
        { messageId: message.id, reason: "Unrelated report" },
      ],
      [`/sync?conversationId=${id}`, "GET", undefined],
    ] as const) {
      expect([403, 404]).toContain(
        (await request(path, method, body, outsider)).status,
      );
    }
    expect((await request("/sync")).status).toBe(401);
  });

  it("keeps read positions monotonic and scoped to their conversation", async () => {
    const a = await register("PlayerOne");
    const b = await register("PlayerTwo");
    const c = await register("PlayerThree");
    const id = await openConversation(a, b);
    const first = await send(a, id, "First");
    const second = await send(a, id, "Second");
    for (const messageId of [second.id, first.id])
      expect(
        (await request(`/conversations/${id}/read`, "POST", { messageId }, b))
          .status,
      ).toBe(200);
    expect(
      (
        (await (
          await request("/sync", "GET", undefined, b)
        ).json()) as SyncResponse
      ).unreadCount,
    ).toBe(0);
    const other = await openConversation(a, c);
    const unrelated = await send(a, other);
    expect([400, 404]).toContain(
      (
        await request(
          `/conversations/${id}/read`,
          "POST",
          { messageId: unrelated.id },
          b,
        )
      ).status,
    );
  });

  it("preserves history while blocking messages in both directions", async () => {
    const a = await register("PlayerOne");
    const b = await register("PlayerTwo");
    const id = await openConversation(a, b);
    await send(a, id);
    expect(
      (await request(`/blocks/${b.account.id}`, "PUT", {}, a)).status,
    ).toBe(200);
    for (const sender of [a, b])
      expect(
        (
          await request(
            `/conversations/${id}/messages`,
            "POST",
            { body: "Blocked", clientId: crypto.randomUUID() },
            sender,
          )
        ).status,
      ).toBe(403);
    const history = (await (
      await request(`/conversations/${id}/messages`, "GET", undefined, b)
    ).json()) as { messages: Message[] };
    expect(history.messages).toHaveLength(1);
    expect(
      (await request(`/blocks/${b.account.id}`, "DELETE", undefined, a)).status,
    ).toBe(200);
    await send(b, id, "Unblocked");
  });

  it("paginates history and message deltas without losing equal-timestamp messages", async () => {
    const a = await register("PlayerOne");
    const b = await register("PlayerTwo");
    const id = await openConversation(a, b);
    await env.DB.batch(
      Array.from({ length: 55 }, (_, i) =>
        env.DB.prepare(
          "INSERT INTO messages(conversation_id,sender_id,body,client_id,created_at) VALUES (?,?,?,?,?)",
        ).bind(
          id,
          a.account.id,
          `Message ${i}`,
          crypto.randomUUID(),
          "2026-01-01T00:00:00.000Z",
        ),
      ),
    );
    const recent = (await (
      await request(`/sync?conversationId=${id}`, "GET", undefined, b)
    ).json()) as SyncResponse;
    expect(recent.messages).toHaveLength(50);
    expect(recent.hasMore).toBe(true);
    const older = (await (
      await request(
        `/conversations/${id}/messages?before=${recent.messages[0].id}`,
        "GET",
        undefined,
        b,
      )
    ).json()) as { messages: Message[]; hasMore: boolean };
    expect(older.messages).toHaveLength(5);
    expect(older.hasMore).toBe(false);
    const allIds = [...older.messages, ...recent.messages].map((m) => m.id);
    expect(new Set(allIds).size).toBe(55);
    const next = await send(a, id, "A newer message");
    const delta = (await (
      await request(
        `/sync?conversationId=${id}&after=${recent.messages.at(-1)!.id}`,
        "GET",
        undefined,
        b,
      )
    ).json()) as SyncResponse;
    expect(delta.messages.map((m) => m.id)).toEqual([next.id]);
  });

  it("allows only admins to review bounded report evidence and resolve reports", async () => {
    const a = await register("PlayerOne");
    const b = await register("PlayerTwo");
    const admin = await register("Moderator");
    await grantAdmin(admin);
    const id = await openConversation(a, b);
    let message: Message | undefined;
    for (let i = 0; i < 8; i++) message = await send(a, id, `Context ${i}`);
    expect(
      (
        await request(
          "/reports",
          "POST",
          { messageId: message!.id, reason: "Abusive message for review" },
          b,
        )
      ).status,
    ).toBe(201);
    expect((await request("/admin/reports", "GET", undefined, a)).status).toBe(
      403,
    );
    const reports = (await (
      await request("/admin/reports", "GET", undefined, admin)
    ).json()) as { reports: Report[] };
    expect(reports.reports).toHaveLength(1);
    expect(reports.reports[0].evidence).toHaveLength(6);
    expect(reports.reports[0].evidence.at(-1)!.id).toBe(message!.id);
    expect(
      (await request(`/conversations/${id}/messages`, "GET", undefined, admin))
        .status,
    ).toBe(404);
    expect(
      (
        await request(
          `/admin/reports/${reports.reports[0].id}/resolve`,
          "POST",
          { reason: "Reviewed with a warning" },
          admin,
        )
      ).status,
    ).toBe(200);
    const actions = (await (
      await request("/admin/actions", "GET", undefined, admin)
    ).json()) as { actions: AdminAction[] };
    expect(actions.actions[0].action).toBe("resolve_report");
  });

  it("enforces manual-only roles, immediate bans and immediate admin revocation", async () => {
    const admin = await register("Moderator");
    const user = await register("PlayerOne");
    const anotherAdmin = await register("AnotherAdmin");
    await grantAdmin(admin);
    await grantAdmin(anotherAdmin);
    expect(
      (
        await request(
          `/admin/users/${user.account.id}/admin`,
          "POST",
          { on: true },
          admin,
        )
      ).status,
    ).toBe(404);
    for (const target of [admin, anotherAdmin])
      expect([403, 409]).toContain(
        (
          await request(
            `/admin/users/${target.account.id}/ban`,
            "POST",
            { reason: "Must be rejected" },
            admin,
          )
        ).status,
      );
    expect(
      (
        await request(
          `/admin/users/${user.account.id}/ban`,
          "POST",
          { reason: "Repeated abusive messages" },
          admin,
        )
      ).status,
    ).toBe(200);
    expect((await request("/sync", "GET", undefined, user)).status).toBe(401);
    expect(
      (
        await request("/auth/login", "POST", {
          identifier: "PlayerOne",
          password,
        })
      ).status,
    ).toBe(403);
    expect((await request(`/players/${user.account.id}`)).status).toBe(404);
    const search = (await (
      await request("/search?q=player", "GET", undefined, admin)
    ).json()) as SearchResponse;
    expect(search.players).toEqual([]);
    const users = (await (
      await request("/admin/users", "GET", undefined, admin)
    ).json()) as { users: AdminUser[] };
    const banned = users.users.find((u) => u.id === user.account.id)!;
    expect(banned.bannedAt).not.toBeNull();
    expect(
      (
        await request(
          `/admin/users/${user.account.id}/unban`,
          "POST",
          { reason: "Appeal accepted", expectedRevision: banned.banRevision },
          admin,
        )
      ).status,
    ).toBe(200);
    await login("PlayerOne");
    await env.DB.prepare("UPDATE users SET is_admin = 0 WHERE id = ?")
      .bind(admin.account.id)
      .run();
    expect(
      (await request("/admin/users", "GET", undefined, admin)).status,
    ).toBe(403);
  });

  it("hashes and verifies only through the actual private Durable Object", async () => {
    const stub = env.PASSWORD_HASHER.getByName("test-passwords");
    const a = await stub.hash(password);
    const b = await stub.hash(password);
    expect(a).not.toBe(b);
    expect(await stub.verify(password, a)).toBe(true);
    expect(await stub.verify(`${password}wrong`, a)).toBe(false);
    expect(await stub.verify(password, "malformed")).toBe(false);
    expect(
      (await request("/passwords/hash", "POST", { password })).status,
    ).toBe(404);
  });
});

describe("local demo seed", () => {
  it("requires a local administrator with a valid CSRF token", async () => {
    const user = await register("SeedOperator");
    const path = "/admin/demo-seed";
    expect((await request(path, "POST")).status).toBe(401);
    expect((await request(path, "POST", undefined, user)).status).toBe(403);
    await grantAdmin(user);
    expect(
      (await request(path, "POST", undefined, { ...user, csrf: "" })).status,
    ).toBe(403);

    const productionOrigin = "https://cgp.example.com";
    const ctx = createExecutionContext();
    const response = await app.fetch(
      new Request(`${productionOrigin}/api${path}`, {
        method: "POST",
        headers: {
          Origin: productionOrigin,
          Cookie: `__Host-${user.cookie}`,
          "X-CSRF-Token": user.csrf,
        },
      }),
      { ...env, LOCAL_DEV: undefined, APP_ORIGIN: productionOrigin },
      ctx,
    );
    expect(response.status).toBe(404);
    await waitOnExecutionContext(ctx);
    const teams = await env.DB.prepare(
      "SELECT COUNT(*) AS count FROM teams",
    ).first<{ count: number }>();
    expect(teams?.count).toBe(0);
  });

  it("seeds players, captained teams and updates once across concurrent requests", async () => {
    const admin = await register("SeedOperator");
    await grantAdmin(admin);
    const path = "/admin/demo-seed";
    const responses = await Promise.all([
      request(path, "POST", undefined, admin),
      request(path, "POST", undefined, admin),
    ]);
    expect(responses.map((response) => response.status)).toEqual([200, 200]);
    const result = await responses[0].json<{
      ok: boolean;
      players: string[];
      teams: string[];
      posts: number;
      demoPassword: string;
    }>();
    expect(await responses[1].json()).toEqual(result);
    expect(result).toMatchObject({
      ok: true,
      players: ["DemoEntry", "DemoAWP", "DemoIGL", "DemoFlex"],
      teams: ["NVG", "NLINE", "RDC"],
      posts: 3,
    });

    const signedIn = await login("DemoEntry", result.demoPassword);
    expect(signedIn.account.isAdmin).toBe(false);
    const teams = (await (
      await request("/teams", "GET", undefined, signedIn)
    ).json()) as TeamsResponse;
    expect(teams.teams).toHaveLength(3);
    expect(teams.teams).toContainEqual(
      expect.objectContaining({
        tag: "NVG",
        captainId: signedIn.account.id,
        memberCount: 1,
      }),
    );
    const posts = (await (await request("/posts")).json()) as PostsResponse;
    expect(posts.posts).toHaveLength(3);
    expect(posts.posts.every((post) => post.bannerUrl === null)).toBe(true);
  });

  it("rolls back earlier seed writes if a team conflicts with existing data", async () => {
    const admin = await register("SeedOperator");
    await grantAdmin(admin);
    const created = await request(
      "/teams",
      "POST",
      { name: "Existing team", tag: "NLINE" },
      admin,
    );
    expect(created.status).toBe(201);

    const response = await request(
      "/admin/demo-seed",
      "POST",
      undefined,
      admin,
    );
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: { code: "CONFLICT" } });
    const counts = await env.DB.prepare(
      `SELECT (SELECT COUNT(*) FROM users) AS users, (SELECT COUNT(*) FROM teams) AS teams,
         (SELECT COUNT(*) FROM team_members) AS members, (SELECT COUNT(*) FROM posts) AS posts`,
    ).first();
    expect(counts).toEqual({ users: 1, teams: 1, members: 1, posts: 0 });
  });
});

describe("home posts and teams", () => {
  it("lets administrators publish updates for the public home feed", async () => {
    const admin = await register("NewsAdmin");
    await grantAdmin(admin);
    const player = await register("NewsReader");
    expect((await request("/posts")).status).toBe(200);
    expect((await request("/admin/posts")).status).toBe(401);
    expect(
      (await request("/admin/posts", "GET", undefined, player)).status,
    ).toBe(403);
    expect(
      (
        await request(
          "/admin/posts",
          "POST",
          { title: "Season update", body: "Registration opens next week." },
          player,
        )
      ).status,
    ).toBe(403);
    const created = await request(
      "/admin/posts",
      "POST",
      {
        title: "Season update",
        body: "Registration opens next week.",
        bannerUrl: "HTTPS://example.com/banner.jpg",
      },
      admin,
    );
    expect(created.status).toBe(201);
    const post = ((await created.json()) as { post: Post }).post;
    expect(post.title).toBe("Season update");
    expect(post.bannerUrl).toBe("https://example.com/banner.jpg");
    expect(post.authorUsername).toBe(admin.account.username);
    const feed = (await (await request("/posts")).json()) as PostsResponse;
    expect(feed.posts.map((item) => item.id)).toContain(post.id);
    expect(feed.posts[0]?.bannerUrl).toBe("https://example.com/banner.jpg");
    const detail = await request(`/posts/${post.id}`);
    expect(detail.status).toBe(200);
    expect(await detail.json()).toEqual({ post });
    for (const bannerUrl of [
      "http://example.com/insecure.jpg",
      "https://user@example.com/banner.jpg",
      "https://:example@example.com/banner.jpg",
      "https://a",
      `https://example.com/${"é".repeat(100)}`,
    ]) {
      const rejected = await request(
        "/admin/posts",
        "POST",
        { title: "Bad banner", body: "Should fail", bannerUrl },
        admin,
      );
      expect(rejected.status).toBe(400);
    }
    const kept = await request(
      `/admin/posts/${post.id}`,
      "PATCH",
      { title: "Season update", body: "Registration opens soon." },
      admin,
    );
    expect(kept.status).toBe(200);
    expect(((await kept.json()) as { post: Post }).post.bannerUrl).toBe(
      "https://example.com/banner.jpg",
    );
    await grantAdmin(player);
    const edited = await request(
      `/admin/posts/${post.id}`,
      "PATCH",
      {
        title: "Season update",
        body: "Registration is open.",
        bannerUrl: "",
      },
      player,
    );
    expect(edited.status).toBe(200);
    expect(((await edited.json()) as { post: Post }).post).toMatchObject({
      id: post.id,
      authorUsername: admin.account.username,
      body: "Registration is open.",
      bannerUrl: null,
    });
    await env.DB.prepare("UPDATE users SET is_admin = 0 WHERE id = ?")
      .bind(player.account.id)
      .run();
    expect(
      (
        await request(
          `/admin/posts/${post.id}`,
          "PATCH",
          { title: "Season update", body: "Registration opens next week." },
          player,
        )
      ).status,
    ).toBe(403);
    expect(
      (await request(`/admin/posts/${post.id}`, "DELETE", undefined, player))
        .status,
    ).toBe(403);
    expect(
      (
        await request(
          "/admin/posts",
          "POST",
          { title: "Another update", body: "Pending review." },
          player,
        )
      ).status,
    ).toBe(403);
    expect(
      ((await (await request("/posts")).json()) as PostsResponse).posts,
    ).toMatchObject([{ id: post.id, body: "Registration is open." }]);
    expect(
      (await request(`/admin/posts/${post.id}`, "DELETE", undefined, admin))
        .status,
    ).toBe(200);
    expect(
      (await request(`/admin/posts/${post.id}`, "DELETE", undefined, admin))
        .status,
    ).toBe(404);
    expect(
      (
        await request(
          `/admin/posts/${post.id}`,
          "PATCH",
          { title: "Season update", body: "Registration is open." },
          admin,
        )
      ).status,
    ).toBe(404);
    expect(
      ((await (await request("/posts")).json()) as PostsResponse).posts,
    ).toEqual([]);
  });

  it("paginates all administrator updates, including tied timestamps, while bounding the public feed", async () => {
    const admin = await register("ArchiveAdmin");
    await grantAdmin(admin);
    const ids = Array.from({ length: 53 }, () => crypto.randomUUID())
      .sort()
      .reverse();
    const createdAt = "2026-01-01T12:00:00.000Z";
    await env.DB.batch(
      ids.map((id, index) =>
        env.DB.prepare(
          "INSERT INTO posts (id, author_id, title, body, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
        ).bind(
          id,
          admin.account.id,
          `Update ${index + 1}`,
          "Synthetic update",
          createdAt,
          createdAt,
        ),
      ),
    );

    async function page(cursor: string | null = null) {
      const response = await request(
        `/admin/posts${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`,
        "GET",
        undefined,
        admin,
      );
      expect(response.status).toBe(200);
      return (await response.json()) as AdminPostsResponse;
    }

    const feed = (await (await request("/posts")).json()) as PostsResponse;
    expect(feed.posts.map((post) => post.id)).toEqual(ids.slice(0, 4));
    const first = await page();
    expect(first.posts.map((post) => post.id)).toEqual(ids.slice(0, 25));
    expect(first.nextCursor).not.toBeNull();
    const second = await page(first.nextCursor);
    expect(second.posts.map((post) => post.id)).toEqual(ids.slice(25, 50));
    expect(second.nextCursor).not.toBeNull();
    const third = await page(second.nextCursor);
    expect(third.posts.map((post) => post.id)).toEqual(ids.slice(50));
    expect(third.nextCursor).toBeNull();
    expect(
      (await request("/admin/posts?cursor=invalid", "GET", undefined, admin))
        .status,
    ).toBe(400);

    const oldest = third.posts.at(-1)!;
    const archived = await request(`/posts/${oldest.id}`);
    expect(archived.status).toBe(200);
    expect(await archived.json()).toEqual({ post: oldest });
    const updated = await request(
      `/admin/posts/${oldest.id}`,
      "PATCH",
      {
        title: "Edited archive update",
        body: oldest.body,
      },
      admin,
    );
    expect(updated.status).toBe(200);
    expect((await page(second.nextCursor)).posts.at(-1)?.title).toBe(
      "Edited archive update",
    );
    expect(await (await request(`/posts/${oldest.id}`)).json()).toMatchObject({
      post: { id: oldest.id, title: "Edited archive update" },
    });
    expect(
      (await request(`/admin/posts/${oldest.id}`, "DELETE", undefined, admin))
        .status,
    ).toBe(200);
    expect(
      (await page(second.nextCursor)).posts.map((post) => post.id),
    ).toEqual(ids.slice(50, -1));
    for (const id of [oldest.id, "invalid"]) {
      const missing = await request(`/posts/${id}`);
      expect(missing.status).toBe(404);
      expect(await missing.json()).toEqual({ error: { code: "NOT_FOUND" } });
    }
  });

  it("keeps separate request counters for public visitors and signed-in readers", async () => {
    const captain = await register("ReadCaptain");
    const created = await request(
      "/teams",
      "POST",
      { name: "Reading Team", tag: "READ" },
      captain,
    );
    expect(created.status).toBe(201);
    const team = ((await created.json()) as { team: TeamSummary }).team;
    await approveTeam(team.id);
    const visitors = ["192.0.2.1", "198.51.100.2"];
    const publicPaths = [
      { path: "/posts", key: "posts" },
      { path: `/teams/${team.id}`, key: "teams:one" },
      { path: `/players/${captain.account.id}/teams`, key: "player-teams" },
    ];
    const privatePaths = [{ path: "/teams", key: "teams" }];

    async function count(key: string) {
      return (
        await env.DB.prepare("SELECT count FROM rate_limits WHERE key = ?")
          .bind(await sha256(key))
          .first<{ count: number }>()
      )?.count;
    }

    for (const { path, key } of publicPaths) {
      for (const visitor of [visitors[0], visitors[1], visitors[0]]) {
        const ctx = createExecutionContext();
        const response = await app.fetch(
          new Request(`https://cgp.example.com/api${path}`, {
            headers: { "CF-Connecting-IP": visitor },
          }),
          {
            ...env,
            LOCAL_DEV: undefined,
            APP_ORIGIN: "https://cgp.example.com",
          },
          ctx,
        );
        expect(response.status).toBe(200);
        await waitOnExecutionContext(ctx);
      }
      expect((await request(path, "GET", undefined, captain)).status).toBe(200);
      expect(await count(`${key}:${visitors[0]}`)).toBe(2);
      expect(await count(`${key}:${visitors[1]}`)).toBe(1);
      expect(await count(`${key}:${captain.account.id}`)).toBe(1);
    }
    const missingPost = await request(
      `/posts/${crypto.randomUUID()}`,
      "GET",
      undefined,
      captain,
    );
    expect(missingPost.status).toBe(404);
    expect(await count(`posts:${captain.account.id}`)).toBe(2);
    for (const { path, key } of privatePaths) {
      expect((await request(path)).status).toBe(401);
      expect((await request(path, "GET", undefined, captain)).status).toBe(200);
      expect((await request(path, "GET", undefined, captain)).status).toBe(200);
      expect(await count(`${key}:${captain.account.id}`)).toBe(2);
    }
  });

  it("creates a team with the founder as captain and rejects duplicate tags", async () => {
    const captain = await register("TeamCaptain");
    const created = await request(
      "/teams",
      "POST",
      { name: "Nova Five", tag: "NOVA" },
      captain,
    );
    expect(created.status).toBe(201);
    const team = ((await created.json()) as { team: TeamSummary }).team;
    expect(team.tag).toBe("NOVA");
    expect(team.status).toBe("pending");
    expect(team.captainId).toBe(captain.account.id);
    expect(team.memberCount).toBe(1);
    const details = (await (
      await request(`/teams/${team.id}`, "GET", undefined, captain)
    ).json()) as {
      team: TeamDetails;
    };
    expect(details.team.members[0]?.role).toBe("captain");
    expect(details.team.members[0]?.id).toBe(captain.account.id);
    expect(
      (
        await request(
          "/teams",
          "POST",
          { name: "Other Squad", tag: "nova" },
          captain,
        )
      ).status,
    ).toBe(409);
    const list = (await (
      await request("/teams", "GET", undefined, captain)
    ).json()) as TeamsResponse;
    expect(list.teams.map((item) => item.id)).toContain(team.id);
    expect((await request("/auth/logout", "POST", {}, captain)).status).toBe(
      200,
    );
    expect(
      (
        await request(
          "/teams",
          "POST",
          { name: "Other Squad", tag: "OS" },
          captain,
        )
      ).status,
    ).toBe(401);
    const current = await login(captain.account.username);
    const admin = await register("TeamAdmin");
    await grantAdmin(admin);
    expect(
      (
        await request(
          `/admin/users/${captain.account.id}/ban`,
          "POST",
          { reason: "Synthetic moderation" },
          admin,
        )
      ).status,
    ).toBe(200);
    expect(
      (
        await request(
          "/teams",
          "POST",
          { name: "Another Squad", tag: "AS" },
          current,
        )
      ).status,
    ).toBe(401);
    const roster = (
      await env.DB.prepare(
        "SELECT team_id, user_id, role FROM team_members",
      ).all()
    ).results;
    expect(roster).toEqual([
      { team_id: team.id, user_id: captain.account.id, role: "captain" },
    ]);
    const storedTeams = (await env.DB.prepare("SELECT id FROM teams").all())
      .results;
    expect(storedTeams).toEqual([{ id: team.id }]);
  });

  it("searches public teams by normalized name and tag through both search entry points", async () => {
    const captain = await register("NovaCaptain");
    async function create(name: string, tag: string, owner = captain) {
      const response = await request("/teams", "POST", { name, tag }, owner);
      expect(response.status).toBe(201);
      return ((await response.json()) as { team: TeamSummary }).team;
    }
    const named = await create("Łódź Nova", "LNV");
    const tagged = await create(
      "Cobalt Five",
      "NOVA",
      await register("CobaltCaptain"),
    );
    const orion = await create(
      "Orion Squad",
      "ORI",
      await register("OrionCaptain"),
    );
    await approveTeam(named.id);
    await approveTeam(tagged.id);
    await approveTeam(orion.id);

    for (const [query, expected] of [
      ["novA", [named.id, tagged.id]],
      ["ŁÓDŹ", [named.id]],
      ["ＮＯＶＡ", [named.id, tagged.id]],
      ["lnv", [named.id]],
      ["%_", []],
      ["界".repeat(64), []],
    ] as const) {
      const encoded = encodeURIComponent(query);
      const search = await request(
        `/search?q=${encoded}&category=teams`,
        "GET",
        undefined,
        captain,
      );
      const directory = await request(
        `/teams?q=${encoded}`,
        "GET",
        undefined,
        captain,
      );
      expect(search.status).toBe(200);
      expect(directory.status).toBe(200);
      const result = (await search.json()) as SearchResponse;
      const listed = (await directory.json()) as TeamsResponse;
      expect(result.players).toEqual([]);
      expect(result.teams.map((team) => team.id).sort()).toEqual(
        [...expected].sort(),
      );
      expect(listed.teams.map((team) => team.id).sort()).toEqual(
        result.teams.map((team) => team.id).sort(),
      );
      expect(result.nextTeamCursor).toBeNull();
      expect(listed.nextCursor).toBeNull();
    }

    const overview = (await (
      await request("/search?q=nova", "GET", undefined, captain)
    ).json()) as SearchResponse;
    expect(overview.players.map((player) => player.id)).toEqual([
      captain.account.id,
    ]);
    expect(overview.teams.map((team) => team.id).sort()).toEqual(
      [named.id, tagged.id].sort(),
    );
    expect(Object.keys(overview.teams[0]).sort()).toEqual([
      "captainId",
      "captainUsername",
      "createdAt",
      "game",
      "iconPixels",
      "id",
      "locked",
      "memberCount",
      "moderationStatus",
      "name",
      "recruiting",
      "starterPlaces",
      "status",
      "substitutePlaces",
      "tag",
    ]);
    expect(JSON.stringify(overview)).not.toContain(captain.account.email);
    expect(overview.categories).toEqual([
      { type: "players", available: true },
      { type: "teams", available: true },
      { type: "tournaments", available: false },
    ]);
    const playersOnly = (await (
      await request(
        "/search?q=nova&category=players",
        "GET",
        undefined,
        captain,
      )
    ).json()) as SearchResponse;
    expect(playersOnly.players).toEqual(overview.players);
    expect(playersOnly.teams).toEqual([]);
    expect(
      (await request("/teams?q=n", "GET", undefined, captain)).status,
    ).toBe(400);
    expect(
      (await request(`/teams?q=${"a".repeat(65)}`, "GET", undefined, captain))
        .status,
    ).toBe(400);
    expect(
      (
        await request(
          "/search?q=nova&category=tournaments",
          "GET",
          undefined,
          captain,
        )
      ).status,
    ).toBe(400);
  });

  it("hides banned team identities from public reads while retaining and restoring membership", async () => {
    const captain = await register("RosterCaptain");
    const member = await register("RosterMate");
    const admin = await register("RosterAdmin");
    await grantAdmin(admin);
    const created = await request(
      "/teams",
      "POST",
      { name: "Aurora Squad", tag: "AUR" },
      captain,
    );
    expect(created.status).toBe(201);
    const team = ((await created.json()) as { team: TeamSummary }).team;
    await approveTeam(team.id);
    await env.DB.prepare(
      "INSERT INTO team_members (team_id, user_id, role) VALUES (?, ?, 'member')",
    )
      .bind(team.id, member.account.id)
      .run();

    async function expectPublic(
      activeCaptain: Client | null,
      visibleMembers: Client[],
    ) {
      const reader = visibleMembers[0] ?? admin;
      const directoryResponse = await request(
        "/teams?q=aur",
        "GET",
        undefined,
        reader,
      );
      const searchResponse = await request(
        "/search?q=aur",
        "GET",
        undefined,
        reader,
      );
      const detailsResponse = await request(
        `/teams/${team.id}`,
        "GET",
        undefined,
        reader,
      );
      expect(directoryResponse.status).toBe(200);
      expect(searchResponse.status).toBe(200);
      expect(detailsResponse.status).toBe(200);
      const directory = (await directoryResponse.json()) as TeamsResponse;
      const search = (await searchResponse.json()) as SearchResponse;
      const details = (await detailsResponse.json()) as { team: TeamDetails };
      const expected = {
        id: team.id,
        captainId: activeCaptain?.account.id ?? null,
        captainUsername: activeCaptain?.account.username ?? null,
        memberCount: visibleMembers.length,
      };
      expect(directory.teams).toHaveLength(1);
      expect(search.teams).toHaveLength(1);
      expect(directory.teams[0]).toMatchObject(expected);
      expect(search.teams[0]).toMatchObject(expected);
      expect(details.team).toMatchObject(expected);
      expect(details.team.members.map((item) => item.id)).toEqual(
        visibleMembers.map((item) => item.account.id),
      );
      const publicData = JSON.stringify([directory, search, details]);
      const visibleIds = new Set(visibleMembers.map((item) => item.account.id));
      for (const hidden of [captain, member].filter(
        (item) => !visibleIds.has(item.account.id),
      )) {
        expect(publicData).not.toContain(hidden.account.id);
        expect(publicData).not.toContain(hidden.account.username);
      }
    }

    async function moderate(user: Client, action: "ban" | "unban") {
      const { users } = await (
        await request("/admin/users", "GET", undefined, admin)
      ).json<{ users: AdminUser[] }>();
      const { banRevision } = users.find(
        (item) => item.id === user.account.id,
      )!;
      expect(
        (
          await request(
            `/admin/users/${user.account.id}/${action}`,
            "POST",
            {
              reason: "Synthetic roster moderation",
              expectedRevision: banRevision,
            },
            admin,
          )
        ).status,
      ).toBe(200);
    }

    await expectPublic(captain, [captain, member]);
    await moderate(member, "ban");
    await expectPublic(captain, [captain]);
    await moderate(captain, "ban");
    await expectPublic(null, []);
    const persistedTeam = await env.DB.prepare(
      "SELECT captain_id FROM teams WHERE id = ?",
    )
      .bind(team.id)
      .first<{ captain_id: string }>();
    expect(persistedTeam?.captain_id).toBe(captain.account.id);
    const stored = await env.DB.prepare(
      "SELECT user_id, role FROM team_members WHERE team_id = ? ORDER BY role",
    )
      .bind(team.id)
      .all();
    expect(stored.results).toEqual([
      { user_id: captain.account.id, role: "captain" },
      { user_id: member.account.id, role: "member" },
    ]);
    await moderate(member, "unban");
    const restoredMember = await login("RosterMate");
    await expectPublic(null, [restoredMember]);
    await moderate(captain, "unban");
    const restoredCaptain = await login("RosterCaptain");
    await expectPublic(restoredCaptain, [restoredCaptain, restoredMember]);
    expect(
      (
        await request(
          `/teams/${crypto.randomUUID()}`,
          "GET",
          undefined,
          restoredCaptain,
        )
      ).status,
    ).toBe(404);
  });

  it("paginates player and team search independently and keeps directory filtering across pages", async () => {
    const captain = await register("OrbitCaptain");
    const createdAt = "2026-01-01T12:00:00.000Z";
    const teams = Array.from({ length: 23 }, (_, index) => ({
      id: crypto.randomUUID(),
      name: `Orbit Team ${index + 1}`,
      tag: `OT${index + 1}`,
    }));
    await env.DB.batch(
      teams.flatMap((team) => [
        env.DB.prepare(
          "INSERT INTO teams (id, name, name_key, tag, tag_key, captain_id, status, icon_pixels, created_at) VALUES (?, ?, ?, ?, ?, ?, 'approved', NULL, ?)",
        ).bind(
          team.id,
          team.name,
          team.name.toLowerCase(),
          team.tag,
          team.tag.toLowerCase(),
          captain.account.id,
          createdAt,
        ),
        env.DB.prepare(
          "INSERT INTO team_members (team_id, user_id, role) VALUES (?, ?, 'captain')",
        ).bind(team.id, captain.account.id),
      ]),
    );
    expect(
      (
        await request(
          "/teams",
          "POST",
          { name: "Other Squad", tag: "OTH" },
          captain,
        )
      ).status,
    ).toBe(201);
    const otherPlayers = Array.from({ length: 22 }, (_, index) => ({
      id: crypto.randomUUID(),
      username: `OrbitPlayer${String(index + 1).padStart(2, "0")}`,
    }));
    await env.DB.batch(
      otherPlayers.map((player) =>
        env.DB.prepare(
          "INSERT INTO users (id, username, username_key, email, email_key, password_hash) VALUES (?, ?, ?, ?, ?, 'synthetic')",
        ).bind(
          player.id,
          player.username,
          player.username.toLowerCase(),
          `${player.username.toLowerCase()}@example.com`,
          `${player.username.toLowerCase()}@example.com`,
        ),
      ),
    );
    const expectedTeams = teams
      .map((team) => team.id)
      .sort()
      .reverse();
    const expectedPlayers = [
      captain.account.id,
      ...otherPlayers.map((player) => player.id),
    ];
    const overview = (await (
      await request("/search?q=orbit", "GET", undefined, captain)
    ).json()) as SearchResponse;
    expect(overview.players.map((player) => player.id)).toEqual(
      expectedPlayers.slice(0, 20),
    );
    expect(overview.teams.map((team) => team.id)).toEqual(
      expectedTeams.slice(0, 20),
    );
    expect(overview.nextCursor).not.toBeNull();
    expect(overview.nextTeamCursor).not.toBeNull();

    const nextTeams = (await (
      await request(
        `/search?q=orbit&category=teams&cursor=${encodeURIComponent(overview.nextTeamCursor!)}`,
        "GET",
        undefined,
        captain,
      )
    ).json()) as SearchResponse;
    expect(nextTeams.players).toEqual([]);
    expect(nextTeams.teams.map((team) => team.id)).toEqual(
      expectedTeams.slice(20),
    );
    expect(nextTeams.nextTeamCursor).toBeNull();
    const nextPlayers = (await (
      await request(
        `/search?q=orbit&cursor=${encodeURIComponent(overview.nextCursor!)}`,
        "GET",
        undefined,
        captain,
      )
    ).json()) as SearchResponse;
    expect(nextPlayers.players.map((player) => player.id)).toEqual(
      expectedPlayers.slice(20),
    );
    expect(nextPlayers.teams).toEqual([]);
    expect(nextPlayers.nextCursor).toBeNull();

    const directory = (await (
      await request("/teams?q=orbit", "GET", undefined, captain)
    ).json()) as TeamsResponse;
    expect(directory.teams).toEqual(overview.teams);
    const nextDirectory = (await (
      await request(
        `/teams?q=orbit&cursor=${encodeURIComponent(directory.nextCursor!)}`,
        "GET",
        undefined,
        captain,
      )
    ).json()) as TeamsResponse;
    expect(nextDirectory.teams).toEqual(nextTeams.teams);
    expect(nextDirectory.nextCursor).toBeNull();
    expect(
      (
        await request(
          `/search?q=orbit&category=teams&cursor=${encodeURIComponent(overview.nextCursor!)}`,
          "GET",
          undefined,
          captain,
        )
      ).status,
    ).toBe(400);
    expect(
      (
        await request(
          "/teams?q=orbit&cursor=invalid",
          "GET",
          undefined,
          captain,
        )
      ).status,
    ).toBe(400);
  });

  it("adds posts and teams through migrations while preserving existing accounts", async () => {
    await reset();
    await applyD1Migrations(env.DB, env.TEST_MIGRATIONS.slice(0, 3));
    const existingId = await legacyPlayer("ExistingPlayer");
    await env.DB.prepare(
      "UPDATE users SET is_admin = 1, game_role = 'awp', game_level = 6 WHERE id = ?",
    )
      .bind(existingId)
      .run();
    await applyD1Migrations(env.DB, env.TEST_MIGRATIONS.slice(3));
    const existing = await login("ExistingPlayer");
    expect(existing.account.emailVerified).toBe(false);
    expect(existing.account.id).toBe(existingId);
    expect(existing.account.gaming.role).toBe("awp");
    expect(existing.account.gaming).not.toHaveProperty("level");
    expect(existing.account.faceit).toBeNull();
    const columns = await env.DB.prepare("PRAGMA table_info(users)").all<{
      name: string;
    }>();
    expect(columns.results.map((column) => column.name)).not.toContain(
      "game_level",
    );
    const me = (await (
      await request("/auth/me", "GET", undefined, existing)
    ).json()) as AuthResponse;
    expect(me.account?.id).toBe(existing.account.id);
    expect(
      ((await (await request("/posts")).json()) as PostsResponse).posts,
    ).toEqual([]);
    expect(
      (
        (await (
          await request("/teams", "GET", undefined, existing)
        ).json()) as TeamsResponse
      ).teams,
    ).toEqual([]);
    expect(
      (
        await request(
          "/admin/posts",
          "POST",
          { title: "Welcome", body: "New feature update." },
          existing,
        )
      ).status,
    ).toBe(201);
    expect(
      (
        await request(
          "/teams",
          "POST",
          { name: "Migrate Team", tag: "MT" },
          existing,
        )
      ).status,
    ).toBe(201);
  });
});
