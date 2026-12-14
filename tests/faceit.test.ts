import { afterEach, describe, expect, it, vi } from "vitest";
import { env } from "cloudflare:workers";
import {
  createExecutionContext,
  waitOnExecutionContext,
} from "cloudflare:test";
import { createHash } from "node:crypto";
import app from "../worker/index";
import { purgeExpiredPrivacyData } from "../worker/privacy-retention";
import type { AuthResponse, PlayerResponse } from "../shared/contracts";
import { login, origin, password, register, type Client } from "./client";

const playerId = "bf99e47b-d2fe-478c-81e2-90cf4471b5b6";
const credentials = {
  FACEIT_CLIENT_ID: "synthetic-client",
  FACEIT_CLIENT_SECRET: "synthetic-secret",
  FACEIT_DATA_API_KEY: "synthetic-data-key",
};
const callbackPath = "/account/faceit/callback";
const yesterday = () =>
  new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString();

async function call(
  path: string,
  client?: Client,
  body?: Record<string, unknown>,
  headerOverrides?: Record<string, string>,
) {
  const headers = new Headers();
  if (client) {
    headers.set("Cookie", client.cookie);
    headers.set("X-CSRF-Token", client.csrf);
  }
  if (body) {
    headers.set("Origin", origin);
    headers.set("Content-Type", "application/json");
  }
  for (const [k, v] of Object.entries(headerOverrides ?? {})) headers.set(k, v);
  const ctx = createExecutionContext();
  const response = await app.fetch(
    new Request(origin + "/api" + path, {
      method: body ? "POST" : "GET",
      headers,
      body: body && JSON.stringify(body),
    }),
    { ...env, ...credentials },
    ctx,
  );
  await waitOnExecutionContext(ctx);
  return response;
}

function provider() {
  const fixture = {
    id: playerId,
    profileId: playerId,
    nickname: "FixturePlayer",
    level: 7 as number | null,
    profileStatus: 200,
    profileReads: 0,
    tokenReads: 0,
    onUserInfo: async () => {},
  };
  const expectedChallenges = new Map<string, string>();
  const fetchProvider = vi.fn(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const req = new Request(input, init);
      if (req.redirect !== "manual")
        throw new Error("Provider redirects must be rejected");
      if (
        req.url === "https://api.faceit.com/auth/v1/oauth/token" &&
        req.method === "POST"
      ) {
        fixture.tokenReads++;
        const form = await req.formData();
        const challenge = createHash("sha256")
          .update(String(form.get("code_verifier") ?? ""))
          .digest("base64url");
        const code = String(form.get("code") ?? "");
        if (
          req.headers.get("Authorization") !==
            "Basic " +
              btoa(
                credentials.FACEIT_CLIENT_ID +
                  ":" +
                  credentials.FACEIT_CLIENT_SECRET,
              ) ||
          form.get("redirect_uri") !== origin + "/api" + callbackPath ||
          form.get("grant_type") !== "authorization_code" ||
          expectedChallenges.get(code) !== challenge
        )
          return new Response(null, { status: 401 });
        expectedChallenges.delete(code);
        return Response.json({
          access_token: "synthetic-access",
          token_type: "Bearer",
          expires_in: 3600,
        });
      }
      if (
        req.url === "https://api.faceit.com/auth/v1/resources/userinfo" &&
        req.headers.get("Authorization") === "Bearer synthetic-access"
      ) {
        await fixture.onUserInfo();
        return Response.json({
          sub: fixture.id,
          nickname: fixture.nickname,
          email: "private@example.com",
        });
      }
      if (
        req.url === "https://open.faceit.com/data/v4/players/" + fixture.id &&
        req.headers.get("Authorization") ===
          "Bearer " + credentials.FACEIT_DATA_API_KEY
      ) {
        fixture.profileReads++;
        return Response.json(
          {
            player_id: fixture.profileId,
            nickname: fixture.nickname,
            games:
              fixture.level === null
                ? {}
                : { cs2: { skill_level: fixture.level } },
          },
          { status: fixture.profileStatus },
        );
      }
      throw new Error("Unexpected request to synthetic provider");
    },
  );
  vi.stubGlobal("fetch", fetchProvider);
  async function start(client: Client) {
    const response = await call("/account/faceit/link", client, {});
    expect(response.status).toBe(200);
    const url = new URL(
      ((await response.json()) as { authorizationUrl: string })
        .authorizationUrl,
    );
    expect(url.origin).toBe("https://accounts.faceit.com");
    expect(url.searchParams.get("client_id")).toBe(
      credentials.FACEIT_CLIENT_ID,
    );
    expect(url.searchParams.get("response_type")).toBe("code");
    expect(url.searchParams.getAll("redirect_popup")).toEqual(["true"]);
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("redirect_uri")).toBe(
      origin + "/api" + callbackPath,
    );
    const state = url.searchParams.get("state")!;
    expect(state.length).toBeGreaterThanOrEqual(32);
    const challenge = url.searchParams.get("code_challenge")!;
    expect(challenge).toMatch(/^[a-zA-Z0-9_-]{43}$/);
    const code = crypto.randomUUID();
    expectedChallenges.set(code, challenge);
    return { state, code };
  }
  async function callback(client: Client, params: Record<string, string>) {
    const response = await call(
      callbackPath + "?" + new URLSearchParams(params),
      client,
    );
    expect([302, 303]).toContain(response.status);
    const location = new URL(response.headers.get("location")!, origin);
    expect(location.origin).toBe(origin);
    expect(location.pathname).toBe("/account");
    expect([...location.searchParams.keys()]).toEqual(["faceit"]);
    return location.searchParams.get("faceit");
  }
  async function link(client: Client) {
    return callback(client, await start(client));
  }
  return { fixture, start, callback, link };
}

async function profile(client: Client) {
  const response = await call("/players/" + client.account.id);
  expect(response.status).toBe(200);
  return (await response.json()) as PlayerResponse;
}

async function currentLinkId(client: Client) {
  const response = await call("/auth/me", client);
  expect(response.status).toBe(200);
  const { account } = (await response.json()) as AuthResponse;
  expect(account?.faceit?.linkId).toBeTypeOf("string");
  return account!.faceit!.linkId;
}

afterEach(() => vi.unstubAllGlobals());

describe("FACEIT account linking", () => {
  it("applies the original timed sanction and independent cooldown after erasure", async () => {
    const mock = provider();
    const owner = await register("TimedOwner");
    const replacement = await register("NextOwner");
    expect(await mock.link(owner)).toBe("linked");
    const until = new Date(Date.now() + 30 * 86400000).toISOString();
    await env.DB.batch([
      env.DB.prepare(
        "UPDATE users SET banned_at = ?, banned_until = ? WHERE id = ?",
      ).bind(yesterday(), until, owner.account.id),
      env.DB.prepare(
        "UPDATE users SET deleted_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?",
      ).bind(owner.account.id),
    ]);
    const reservation = () =>
      env.DB.prepare(
        "SELECT sanction_user_id, sanction_until FROM faceit_privacy_reservations WHERE player_id = ?",
      )
        .bind(playerId)
        .first();
    expect(await reservation()).toEqual({
      sanction_user_id: owner.account.id,
      sanction_until: until,
    });
    await env.DB.prepare(
      "UPDATE faceit_privacy_reservations SET expires_at = ? WHERE player_id = ?",
    )
      .bind(yesterday(), playerId)
      .run();
    expect(await mock.link(replacement)).toBe("conflict");
    await env.DB.prepare(
      "UPDATE faceit_privacy_reservations SET sanction_until = ?, expires_at = ? WHERE player_id = ?",
    )
      .bind(yesterday(), until, playerId)
      .run();
    expect(await mock.link(replacement)).toBe("conflict");
    await env.DB.prepare(
      "UPDATE faceit_privacy_reservations SET expires_at = ? WHERE player_id = ?",
    )
      .bind(yesterday(), playerId)
      .run();
    expect(await mock.link(replacement)).toBe("linked");
    await purgeExpiredPrivacyData(env.DB);
    expect(await reservation()).toBeNull();
  });

  it.each(["before", "after"])(
    "keeps the transfer cooldown when a timed ban expires %s account erasure",
    async (when) => {
      const mock = provider();
      const owner = await register("CooldownOwner");
      const replacement = await register("CooldownNext");
      expect(await mock.link(owner)).toBe("linked");
      const hour = 3600000;
      const erasedAt = Date.now() - 2 * hour;
      const until = erasedAt + (when === "before" ? -hour : hour);
      const cooldown = new Date(erasedAt + 7 * 24 * hour).toISOString();
      await env.DB.batch([
        env.DB.prepare(
          "UPDATE users SET banned_at = ?, banned_until = ? WHERE id = ?",
        ).bind(
          new Date(until - 24 * hour).toISOString(),
          new Date(until).toISOString(),
          owner.account.id,
        ),
        env.DB.prepare("UPDATE users SET deleted_at = ? WHERE id = ?").bind(
          new Date(erasedAt).toISOString(),
          owner.account.id,
        ),
      ]);
      const reservation = () =>
        env.DB.prepare(
          "SELECT expires_at, sanction_user_id, sanction_until FROM faceit_privacy_reservations WHERE player_id = ?",
        )
          .bind(playerId)
          .first();
      expect(await reservation()).toEqual({
        expires_at: cooldown,
        sanction_user_id: when === "before" ? null : owner.account.id,
        sanction_until:
          when === "before" ? null : new Date(until).toISOString(),
      });
      await purgeExpiredPrivacyData(env.DB);
      expect(await reservation()).toEqual({
        expires_at: cooldown,
        sanction_user_id: null,
        sanction_until: null,
      });
      expect(await mock.link(replacement)).toBe("conflict");
    },
  );

  it.each([false, true])(
    "retains only the transfer or sanction reservation after account erasure (banned: %s)",
    async (banned) => {
      const mock = provider();
      const owner = await register("DepartingOwner");
      const replacement = await register("NewOwner");
      expect(await mock.link(owner)).toBe("linked");
      if (banned) {
        await env.DB.prepare(
          "UPDATE users SET banned_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?",
        )
          .bind(owner.account.id)
          .run();
      }
      await env.DB.prepare(
        "UPDATE users SET deleted_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?",
      )
        .bind(owner.account.id)
        .run();
      expect(
        await env.DB.prepare(
          "SELECT COUNT(*) AS n FROM faceit_links WHERE user_id = ?",
        )
          .bind(owner.account.id)
          .first("n"),
      ).toBe(0);
      expect(
        await env.DB.prepare(
          "SELECT sanction_user_id FROM faceit_privacy_reservations WHERE player_id = ?",
        )
          .bind(playerId)
          .first("sanction_user_id"),
      ).toBe(banned ? owner.account.id : null);
      expect(await mock.link(replacement)).toBe("conflict");
      await env.DB.prepare(
        "UPDATE faceit_privacy_reservations SET expires_at = ? WHERE player_id = ?",
      )
        .bind(yesterday(), playerId)
        .run();
      if (banned) {
        expect(await mock.link(replacement)).toBe("conflict");
        await env.DB.prepare(
          "UPDATE faceit_privacy_reservations SET sanction_user_id = NULL WHERE player_id = ?",
        )
          .bind(playerId)
          .run();
      }
      expect(await mock.link(replacement)).toBe("linked");
    },
  );

  it("binds OAuth consent to the initiating CGP session, consumes it once, and displays only public data", async () => {
    const mock = provider();
    const owner = await register("FaceitOwner");
    const anotherSession = await login(owner.account.username);
    const me = await call("/auth/me", owner);
    expect(
      ((await me.json()) as AuthResponse).account?.faceitLinkAvailable,
    ).toBe(true);
    const flow = await mock.start(owner);
    expect(await mock.callback(anotherSession, flow)).toBe("invalid");
    expect(mock.fixture.tokenReads).toBe(0);
    expect(await mock.callback(owner, flow)).toBe("linked");
    expect(await mock.callback(owner, flow)).toBe("invalid");
    expect(mock.fixture.tokenReads).toBe(1);
    const publicData = await profile(owner);
    expect(publicData.faceit).toEqual({
      nickname: "FixturePlayer",
      level: 7,
      checkedAt: expect.any(String),
      status: "current",
    });
    expect(JSON.stringify(publicData)).not.toContain(playerId);
    expect(JSON.stringify(publicData)).not.toContain("private@example.com");
    expect(JSON.stringify(publicData)).not.toContain("synthetic-access");
    expect(publicData.gaming).not.toHaveProperty("level");
    expect(mock.fixture.profileReads).toBe(1);
  });

  it("requires a trusted write and handles expiry, cancelled consent and session revocation", async () => {
    const mock = provider();
    const owner = await register("ConsentOwner");
    expect((await call("/account/faceit/link", undefined, {})).status).toBe(
      401,
    );
    expect(
      (await call("/account/faceit/link", owner, {}, { "X-CSRF-Token": "" }))
        .status,
    ).toBe(403);
    expect(
      (
        await call(
          "/account/faceit/link",
          owner,
          {},
          { Origin: "https://example.net" },
        )
      ).status,
    ).toBe(403);
    const cancelled = await mock.start(owner);
    expect(
      await mock.callback(owner, {
        state: cancelled.state,
        error: "access_denied",
      }),
    ).toBe("cancelled");
    expect(await mock.callback(owner, cancelled)).toBe("invalid");
    const expired = await mock.start(owner);
    await env.DB.prepare(
      "UPDATE faceit_link_requests SET expires_at = ? WHERE user_id = ?",
    )
      .bind(yesterday(), owner.account.id)
      .run();
    expect(await mock.callback(owner, expired)).toBe("invalid");
    expect(mock.fixture.tokenReads).toBe(0);
    mock.fixture.onUserInfo = async () => {
      await env.DB.prepare("DELETE FROM sessions WHERE user_id = ?")
        .bind(owner.account.id)
        .run();
    };
    expect(await mock.link(owner)).not.toBe("linked");
    expect((await profile(owner)).faceit).toBeNull();
  });

  it("keeps the nickname and treats a zero CS2 skill level as unknown", async () => {
    const mock = provider();
    const owner = await register("UnrankedPlayer");
    mock.fixture.level = 0;
    expect(await mock.link(owner)).toBe("linked");
    expect((await profile(owner)).faceit).toEqual({
      nickname: mock.fixture.nickname,
      level: null,
      checkedAt: expect.any(String),
      status: "current",
    });
  });

  it("handles absent CS2 data and preserves the last good data across a failed refresh and retries", async () => {
    const mock = provider();
    const owner = await register("RefreshingOwner");
    mock.fixture.level = null;
    expect(await mock.link(owner)).toBe("linked");
    const initial = (await profile(owner)).faceit!;
    expect(initial.level).toBeNull();
    expect(initial.status).toBe("current");
    const old = yesterday();
    await env.DB.prepare(
      "UPDATE faceit_links SET checked_at = ?, retry_after = NULL WHERE user_id = ?",
    )
      .bind(old, owner.account.id)
      .run();
    const me = await call("/auth/me", owner);
    expect(((await me.json()) as AuthResponse).account?.faceit?.status).toBe(
      "stale",
    );
    expect(mock.fixture.profileReads).toBe(1);
    mock.fixture.profileStatus = 503;
    const stale = await Promise.all([profile(owner), profile(owner)]);
    expect(stale.every((p) => p.faceit?.nickname === initial.nickname)).toBe(
      true,
    );
    expect((await profile(owner)).faceit).toEqual({
      ...initial,
      checkedAt: old,
      status: "stale",
    });
    expect(mock.fixture.profileReads).toBe(2);
    await env.DB.prepare(
      "UPDATE faceit_links SET retry_after = NULL WHERE user_id = ?",
    )
      .bind(owner.account.id)
      .run();
    mock.fixture.profileStatus = 200;
    mock.fixture.level = 9;
    mock.fixture.nickname = "NewNickname";
    const refresh = await call("/account/faceit/refresh", owner, {});
    expect(refresh.status).toBe(200);
    expect(await refresh.json()).toMatchObject({
      faceit: { linkId: await currentLinkId(owner) },
    });
    expect((await profile(owner)).faceit).toEqual({
      nickname: "NewNickname",
      level: 9,
      checkedAt: expect.any(String),
      status: "current",
    });
    const count = mock.fixture.profileReads;
    expect((await call("/account/faceit/refresh", owner, {})).status).toBe(429);
    expect(mock.fixture.profileReads).toBe(count);
  });

  it("publishes no mismatched details and recovers a linked identity after the next sign-in", async () => {
    const mock = provider();
    const owner = await register("MissingFaceit");
    mock.fixture.profileId = crypto.randomUUID();
    expect(await mock.link(owner)).toBe("linked");
    expect((await profile(owner)).faceit).toEqual({
      nickname: null,
      level: null,
      checkedAt: null,
      status: "unavailable",
    });
    expect(mock.fixture.profileReads).toBe(1);
    expect((await call("/auth/logout", owner, {})).status).toBe(200);
    const newSession = await login("MissingFaceit");
    expect(newSession.account.faceit?.status).toBe("unavailable");
    expect(mock.fixture.profileReads).toBe(1);
    await env.DB.prepare(
      "UPDATE faceit_links SET retry_after = NULL WHERE user_id = ?",
    )
      .bind(owner.account.id)
      .run();
    mock.fixture.profileId = playerId;
    expect((await profile(owner)).faceit).toMatchObject({
      nickname: "FixturePlayer",
      level: 7,
      status: "current",
    });
    expect(mock.fixture.profileReads).toBe(2);
  });

  it("keeps a banned player's identity reserved and allows transfer only after unlink and cooldown", async () => {
    const mock = provider();
    const first = await register("FirstFaceit");
    const second = await register("NextFaceit");
    const claims = await Promise.all([mock.link(first), mock.link(second)]);
    expect(claims.sort()).toEqual(["conflict", "linked"]);
    const owner = (await profile(first)).faceit ? first : second;
    const other = owner === first ? second : first;
    await env.DB.prepare("UPDATE users SET banned_at = ? WHERE id = ?")
      .bind(new Date().toISOString(), owner.account.id)
      .run();
    expect((await call("/players/" + owner.account.id)).status).toBe(404);
    expect(await mock.link(other)).toBe("conflict");
    await env.DB.prepare("UPDATE users SET banned_at = NULL WHERE id = ?")
      .bind(owner.account.id)
      .run();
    const firstLinkId = await currentLinkId(owner);
    expect(
      (
        await call("/account/faceit/unlink", owner, {
          currentPassword: "incorrect",
          linkId: firstLinkId,
        })
      ).status,
    ).toBe(401);
    expect((await profile(owner)).faceit).not.toBeNull();
    expect(
      (
        await call("/account/faceit/unlink", owner, {
          currentPassword: password,
          linkId: firstLinkId,
        })
      ).status,
    ).toBe(200);
    expect((await profile(owner)).faceit).toBeNull();
    expect(await mock.link(other)).toBe("conflict");
    const nextLink = await mock.start(owner);
    const staleConfirmation = {
      currentPassword: password,
      linkId: firstLinkId,
    };
    expect(
      (await call("/account/faceit/unlink", owner, staleConfirmation)).status,
    ).toBe(409);
    expect(await mock.callback(owner, nextLink)).toBe("linked");
    const secondLinkId = await currentLinkId(owner);
    expect(secondLinkId).not.toBe(firstLinkId);
    const stale = await call(
      "/account/faceit/unlink",
      owner,
      staleConfirmation,
    );
    expect(stale.status).toBe(409);
    expect(await stale.json()).toEqual({
      error: { code: "FACEIT_LINK_CHANGED" },
    });
    expect(await currentLinkId(owner)).toBe(secondLinkId);
    expect(
      (
        await call("/account/faceit/unlink", owner, {
          currentPassword: password,
          linkId: secondLinkId,
        })
      ).status,
    ).toBe(200);
    const old = new Date(Date.now() - 8 * 24 * 60 * 60 * 1000).toISOString();
    await env.DB.prepare(
      "UPDATE faceit_links SET unlinked_at = ? WHERE user_id = ?",
    )
      .bind(old, owner.account.id)
      .run();
    expect(await mock.link(other)).toBe("linked");
    const history = await env.DB.prepare(
      "SELECT id,user_id,player_id,unlinked_at FROM faceit_links ORDER BY id",
    ).all<{
      id: string;
      user_id: string;
      player_id: string;
      unlinked_at: string | null;
    }>();
    expect(
      history.results.filter(
        (r) =>
          r.user_id === owner.account.id &&
          r.player_id === playerId &&
          r.unlinked_at,
      ),
    ).toHaveLength(2);
    expect(
      history.results.filter(
        (r) =>
          r.user_id === other.account.id &&
          r.player_id === playerId &&
          !r.unlinked_at,
      ),
    ).toHaveLength(1);
    expect((await profile(owner)).faceit).toBeNull();
  });
});
