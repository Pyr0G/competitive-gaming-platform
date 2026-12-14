import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createExecutionContext,
  waitOnExecutionContext,
} from "cloudflare:test";
import { env } from "cloudflare:workers";
import app from "../worker/index";
import {
  accountLevel,
  faceitLevel,
  valorantLevel,
  type GameAccountResponse,
  type OwnGameAccountsResponse,
  type PlayerGameAccountsResponse,
} from "../shared/game-accounts";
import { normalizeIdentifier } from "../worker/game-account-providers";
import * as store from "../worker/game-account-store";
import { origin, register, type Client } from "./client";

async function call(
  path: string,
  client?: Client,
  method = "GET",
  body?: unknown,
  extra: Record<string, string> = {},
) {
  const headers = new Headers({ Origin: origin });
  if (client) {
    headers.set("Cookie", client.cookie);
    headers.set("X-CSRF-Token", client.csrf);
  }
  if (body !== undefined) headers.set("Content-Type", "application/json");
  const ctx = createExecutionContext();
  const response = await app.fetch(
    new Request(`${origin}/api${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
    { ...env, ...extra },
    ctx,
  );
  await waitOnExecutionContext(ctx);
  return response;
}

async function link(client: Client, body: object, extra = {}) {
  return call("/account/game-accounts", client, "POST", body, extra);
}

async function account(response: Response) {
  expect(response.ok).toBe(true);
  return ((await response.json()) as GameAccountResponse).account;
}

async function publicAccounts(player: Client) {
  const response = await call(`/players/${player.account.id}/game-accounts`);
  expect(response.status).toBe(200);
  return ((await response.json()) as PlayerGameAccountsResponse).accounts;
}

async function expectError(response: Response, status: number, code: string) {
  expect(response.status).toBe(status);
  expect(await response.json()).toEqual({ error: { code } });
}

const steamKeys = { STEAM_API_KEY: "synthetic-steam" };
const steamId = "76561198000000042";
const steamLink = { provider: "steam", identifier: "live_awper" };

function steamAction(player: Client, action: "sync" | "verify") {
  return call(
    `/account/game-accounts/steam/${action}`,
    player,
    "POST",
    undefined,
    steamKeys,
  );
}

function steamProvider() {
  const fixture = {
    profile: { steamid: steamId, personaname: "Live Awper" },
    available: true,
    gamesAvailable: true,
    onSummary: async () => {},
    requests: [] as string[],
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = new Request(input, init);
      expect(request.redirect).toBe("manual");
      const url = new URL(request.url);
      fixture.requests.push(url.pathname);
      expect(url.searchParams.get("key")).toBe(steamKeys.STEAM_API_KEY);
      if (url.pathname.includes("ResolveVanityURL"))
        return Response.json({ response: { success: 1, steamid: steamId } });
      if (url.pathname.includes("GetPlayerSummaries")) {
        await fixture.onSummary();
        if (!fixture.available) return new Response(null, { status: 503 });
        return Response.json({ response: { players: [fixture.profile] } });
      }
      if (url.pathname.includes("GetOwnedGames")) {
        if (!fixture.gamesAvailable) return new Response(null, { status: 503 });
        return Response.json({
          response: { games: [{ appid: 730, playtime_forever: 90000 }] },
        });
      }
      return new Response(null, { status: 404 });
    }),
  );
  return fixture;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("game account identifiers and levels", () => {
  it("normalizes provider identifiers", () => {
    expect(normalizeIdentifier("faceit", " s1mple_fan ")).toBe("s1mple_fan");
    expect(normalizeIdentifier("faceit", "bad name")).toBeNull();
    expect(
      normalizeIdentifier(
        "steam",
        "https://steamcommunity.com/id/demo_player/",
      ),
    ).toBe("demo_player");
    expect(
      normalizeIdentifier(
        "steam",
        "https://steamcommunity.com/profiles/76561198000000001",
      ),
    ).toBe("76561198000000001");
    expect(
      normalizeIdentifier("steam", "https://steamcommunity.com/profiles/abc"),
    ).toBeNull();
    expect(normalizeIdentifier("riot", "Demo Duelist#EUW1")).toBe(
      "Demo Duelist#EUW1",
    );
    expect(normalizeIdentifier("riot", "NoTag")).toBeNull();
  });

  it("maps provider ratings to listing levels", () => {
    expect(faceitLevel(400)).toBe(1);
    expect(faceitLevel(1200)).toBe(5);
    expect(faceitLevel(2400)).toBe(10);
    expect(valorantLevel("Iron 1")).toBe(1);
    expect(valorantLevel("Gold 2")).toBe(5);
    expect(valorantLevel("Radiant")).toBe(10);
    expect(valorantLevel("Unranked")).toBeNull();
    expect(
      accountLevel({
        provider: "riot",
        game: "valorant",
        displayName: "Demo#EUW",
        elo: null,
        skillLevel: null,
        rankLabel: "Diamond 3",
        playHours: null,
        verification: "verified",
        source: "sandbox",
        syncedAt: new Date().toISOString(),
      }),
    ).toBe(8);
  });
});

describe("sandbox game accounts", () => {
  it("requires a session and CSRF token", async () => {
    expect((await call("/account/game-accounts")).status).toBe(401);
    const player = await register("AccountsGuard");
    const response = await call(
      "/account/game-accounts",
      { ...player, csrf: "0".repeat(64) },
      "POST",
      { provider: "faceit", identifier: "demo_entry" },
    );
    expect(response.status).toBe(403);
  });

  it("links, verifies, publishes, syncs and unlinks an account", async () => {
    const player = await register("AccountsOwner");
    const empty = await call("/account/game-accounts", player);
    expect((await empty.json()) as OwnGameAccountsResponse).toEqual({
      accounts: [],
      modes: { faceit: "sandbox", steam: "sandbox", riot: "sandbox" },
    });

    const created = await link(player, {
      provider: "faceit",
      identifier: "demo_entry",
    });
    expect(created.status).toBe(201);
    const linked = await account(created);
    expect(linked).toMatchObject({
      provider: "faceit",
      game: "cs2",
      displayName: "demo_entry",
      verification: "pending",
      source: "sandbox",
    });
    expect(linked.verificationCode).toMatch(/^CGP-[0-9A-F]{12}$/);
    expect(linked.skillLevel).toBe(faceitLevel(linked.elo!));

    const again = await account(
      await link(player, { provider: "faceit", identifier: "demo_entry" }),
    );
    expect(again.elo).toBe(linked.elo);

    expect(await publicAccounts(player)).toEqual([]);

    const verified = await call(
      "/account/game-accounts/faceit/verify",
      player,
      "POST",
    );
    expect(verified.status).toBe(200);
    expect(await account(verified)).toMatchObject({ verification: "verified" });

    const visible = await publicAccounts(player);
    expect(visible).toHaveLength(1);
    expect(visible[0]).not.toHaveProperty("externalId");
    expect(visible[0]).not.toHaveProperty("verificationCode");

    const synced = await call(
      "/account/game-accounts/faceit/sync",
      player,
      "POST",
    );
    expect(synced.status).toBe(200);
    expect(await account(synced)).toMatchObject({ verification: "verified" });

    const removed = await call(
      "/account/game-accounts/faceit",
      player,
      "DELETE",
    );
    expect(removed.status).toBe(200);
    expect(
      (await call("/account/game-accounts/faceit", player, "DELETE")).status,
    ).toBe(404);
  });

  it("links Riot IDs with a region and Steam profile links", async () => {
    const player = await register("AccountsMulti");
    const riot = await account(
      await link(player, {
        provider: "riot",
        identifier: "Demo Duelist#EUW1",
        region: "europe",
      }),
    );
    expect(riot).toMatchObject({ game: "valorant", region: "europe" });
    expect(riot.rankLabel).toMatch(/^[A-Z][a-z]+ [1-3]$/);
    const steam = await account(
      await link(player, {
        provider: "steam",
        identifier: "https://steamcommunity.com/id/demo_awper",
      }),
    );
    expect(steam).toMatchObject({ lookup: "demo_awper", game: "cs2" });
    expect(steam.externalId).toMatch(/^7656119\d{10}$/);
    expect(steam.playHours).toBeGreaterThan(0);
    const invalid = await link(player, {
      provider: "riot",
      identifier: "missing-tag",
    });
    expect(invalid.status).toBe(400);
  });

  it("keeps one verified owner per provider account", async () => {
    const first = await register("AccountsFirst");
    const second = await register("AccountsSecond");
    await link(first, { provider: "steam", identifier: "shared_profile" });
    await call("/account/game-accounts/steam/verify", first, "POST");
    const claim = await link(second, {
      provider: "steam",
      identifier: "shared_profile",
    });
    expect(claim.status).toBe(409);
    expect(await claim.json()).toEqual({
      error: { code: "GAME_ACCOUNT_TAKEN" },
    });
  });

  it("restores badges when a timed ban expires", async () => {
    const player = await register("TimedBanOwner");
    await link(player, steamLink);
    expect(
      (await call("/account/game-accounts/steam/verify", player, "POST"))
        .status,
    ).toBe(200);
    await env.DB.prepare(
      "UPDATE users SET banned_at = '2020-01-01T00:00:00.000Z', banned_until = '2099-01-02T00:00:00.000Z' WHERE id = ?",
    )
      .bind(player.account.id)
      .run();
    expect(await publicAccounts(player)).toEqual([]);
    await env.DB.prepare(
      "UPDATE users SET banned_until = '2020-01-02T00:00:00.000Z' WHERE id = ?",
    )
      .bind(player.account.id)
      .run();
    expect(await publicAccounts(player)).toMatchObject([{ provider: "steam" }]);
  });

  it("removes game accounts when the owner is erased", async () => {
    const player = await register("AccountsErased");
    await link(player, { provider: "faceit", identifier: "erased_player" });
    await env.DB.prepare(
      "UPDATE users SET deleted_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?",
    )
      .bind(player.account.id)
      .run();
    const left = await env.DB.prepare(
      "SELECT COUNT(*) AS count FROM player_game_accounts WHERE user_id = ?",
    )
      .bind(player.account.id)
      .first<number>("count");
    expect(left).toBe(0);
  });
});

describe("live game account adapters", () => {
  it("rejects unknown live accounts instead of storing sandbox data", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(null, { status: 404 })),
    );
    const player = await register("LiveMissing");
    const response = await link(
      player,
      { provider: "faceit", identifier: "no_such_player" },
      { FACEIT_API_KEY: "synthetic-key" },
    );
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({
      error: { code: "GAME_ACCOUNT_NOT_FOUND" },
    });
  });

  it("verifies a fresh Steam profile and omits the challenge from synced badges", async () => {
    const steam = steamProvider();
    const player = await register("LiveSteam");
    const created = await link(player, steamLink, steamKeys);
    expect(created.status).toBe(201);
    const linked = await account(created);
    expect(linked).toMatchObject({
      externalId: steamId,
      displayName: "Live Awper",
      playHours: 1500,
      source: "live",
      verification: "pending",
    });
    expect(linked.verificationCode).toMatch(/^CGP-[0-9A-F]{12}$/);
    await expectError(
      await steamAction(player, "verify"),
      409,
      "GAME_ACCOUNT_CODE_MISSING",
    );
    steam.profile.personaname = `Live Awper ${linked.verificationCode}`;
    steam.profile.steamid = "76561198000000043";
    await expectError(
      await steamAction(player, "verify"),
      503,
      "SERVICE_UNAVAILABLE",
    );
    steam.profile.steamid = steamId;
    const verified = await steamAction(player, "verify");
    expect(verified.status).toBe(200);
    expect(await account(verified)).toMatchObject({ verification: "verified" });
    expect(steam.requests).toContain("/ISteamUser/ResolveVanityURL/v1/");
    expect((await steamAction(player, "sync")).status).toBe(200);
    expect(await publicAccounts(player)).toMatchObject([
      { displayName: "Live Awper", source: "live" },
    ]);
  });

  it("keeps the previous playtime and timestamp when only the Steam games request fails", async () => {
    const steam = steamProvider();
    const player = await register("SteamPlaytime");
    const linked = await account(await link(player, steamLink, steamKeys));
    steam.gamesAvailable = false;
    await expectError(
      await steamAction(player, "sync"),
      503,
      "SERVICE_UNAVAILABLE",
    );
    const row = await store.findOwn(env.DB, player.account.id, "steam");
    expect(row).toMatchObject({ play_hours: 1500, synced_at: linked.syncedAt });
  });

  it("preserves the provider timestamp on a cached lookup", async () => {
    const steam = steamProvider();
    const player = await register("SteamCached");
    const linked = await account(await link(player, steamLink, steamKeys));
    const firstReads = steam.requests.length;
    const cached = await account(await link(player, steamLink, steamKeys));
    expect(steam.requests).toHaveLength(firstReads);
    expect(cached.syncedAt).toBe(linked.syncedAt);
    expect(cached.verificationCode).not.toBe(linked.verificationCode);
  });

  it("does not use a cached challenge as proof or record a failed sync as current", async () => {
    const steam = steamProvider();
    const player = await register("SteamRefresh");
    const linked = await account(await link(player, steamLink, steamKeys));
    steam.profile.personaname = `Live Awper ${linked.verificationCode}`;
    const synced = await account(await steamAction(player, "sync"));
    expect(synced.verification).toBe("pending");
    steam.available = false;
    await expectError(
      await steamAction(player, "verify"),
      503,
      "SERVICE_UNAVAILABLE",
    );
    await expectError(
      await steamAction(player, "sync"),
      503,
      "SERVICE_UNAVAILABLE",
    );
    const row = await store.findOwn(env.DB, player.account.id, "steam");
    expect(row).toMatchObject({
      verification: "pending",
      synced_at: synced.syncedAt,
    });
    expect(await publicAccounts(player)).toEqual([]);
  });

  it.each(["verify", "sync"] as const)(
    "returns a conflict if Steam is relinked during %s",
    async (action) => {
      const steam = steamProvider();
      const player = await register("SteamRelink");
      const first = await account(await link(player, steamLink, steamKeys));
      steam.profile.personaname = `Live Awper ${first.verificationCode}`;
      let replacementCode: string | undefined;
      steam.onSummary = async () => {
        steam.onSummary = async () => {};
        const replacement = await account(
          await link(player, steamLink, steamKeys),
        );
        replacementCode = replacement.verificationCode;
      };
      await expectError(
        await steamAction(player, action),
        409,
        "GAME_ACCOUNT_CHANGED",
      );
      expect(replacementCode).toBeDefined();
      expect(replacementCode).not.toBe(first.verificationCode);
      await expectError(
        await steamAction(player, "verify"),
        409,
        "GAME_ACCOUNT_CODE_MISSING",
      );
      expect(await publicAccounts(player)).toEqual([]);
    },
  );

  it.each(["verify", "sync"] as const)(
    "rejects a session revoked during Steam %s",
    async (action) => {
      const steam = steamProvider();
      const player = await register("SteamRevocation");
      const linked = await account(await link(player, steamLink, steamKeys));
      steam.profile.personaname = `Live Awper ${linked.verificationCode}`;
      steam.onSummary = async () => {
        await env.DB.prepare("DELETE FROM sessions WHERE user_id = ?")
          .bind(player.account.id)
          .run();
      };
      await expectError(
        await steamAction(player, action),
        401,
        "UNAUTHENTICATED",
      );
      expect(await publicAccounts(player)).toEqual([]);
    },
  );

  it("requires the FACEIT OAuth link and cannot verify Riot IDs live", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = new URL(new Request(input).url);
        if (url.hostname === "open.faceit.com")
          return Response.json({
            player_id: "8f7c4f0e-3d55-4c41-9a43-3f0b8a2a0c11",
            nickname: "live_entry",
            games: { cs2: { faceit_elo: 1820, skill_level: 9 } },
          });
        return Response.json({
          puuid: "synthetic-puuid",
          gameName: "Live Duelist",
          tagLine: "EUW",
        });
      }),
    );
    const keys = {
      FACEIT_API_KEY: "synthetic-faceit",
      RIOT_API_KEY: "synthetic-riot",
    };
    const player = await register("LiveVerify");
    const faceit = await account(
      await link(
        player,
        { provider: "faceit", identifier: "live_entry" },
        keys,
      ),
    );
    expect(faceit).toMatchObject({ elo: 1820, skillLevel: 9, source: "live" });
    const needsLink = await call(
      "/account/game-accounts/faceit/verify",
      player,
      "POST",
      undefined,
      keys,
    );
    expect(await needsLink.json()).toEqual({
      error: { code: "GAME_ACCOUNT_FACEIT_LINK_REQUIRED" },
    });

    await env.DB.prepare(
      "INSERT INTO faceit_links (id, user_id, player_id) VALUES (?, ?, ?)",
    )
      .bind(crypto.randomUUID(), player.account.id, faceit.externalId)
      .run();
    const verified = await call(
      "/account/game-accounts/faceit/verify",
      player,
      "POST",
      undefined,
      keys,
    );
    expect(await account(verified)).toMatchObject({ verification: "verified" });

    await link(
      player,
      { provider: "riot", identifier: "Live Duelist#EUW", region: "europe" },
      keys,
    );
    const riot = await call(
      "/account/game-accounts/riot/verify",
      player,
      "POST",
      undefined,
      keys,
    );
    expect(riot.status).toBe(409);
    expect(await riot.json()).toEqual({
      error: { code: "GAME_ACCOUNT_VERIFICATION_UNAVAILABLE" },
    });

    await env.DB.prepare(
      "UPDATE faceit_links SET unlinked_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE user_id = ?",
    )
      .bind(player.account.id)
      .run();
    const listed = (await (
      await call("/account/game-accounts", player, "GET", undefined, keys)
    ).json()) as OwnGameAccountsResponse;
    expect(
      listed.accounts.find((item) => item.provider === "faceit"),
    ).toMatchObject({ verification: "pending", verifiedAt: null });
  });

  it("checks active FACEIT ownership on both writes and accepts an unknown skill level", async () => {
    const player = await register("LiveFaceit");
    const keys = { FACEIT_API_KEY: "synthetic-faceit" };
    const body = { provider: "faceit", identifier: "live_entry" };
    const playerId = crypto.randomUUID();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({
          player_id: playerId,
          nickname: body.identifier,
          games: { cs2: { faceit_elo: 900, skill_level: 0 } },
        }),
      ),
    );
    const connect = () =>
      env.DB.prepare(
        "INSERT INTO faceit_links (id, user_id, player_id) VALUES (?, ?, ?)",
      )
        .bind(crypto.randomUUID(), player.account.id, playerId)
        .run();
    const disconnect = () =>
      env.DB.prepare(
        "UPDATE faceit_links SET unlinked_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE user_id = ? AND unlinked_at IS NULL",
      )
        .bind(player.account.id)
        .run();

    await connect();
    const { saveAccount, markVerified } = store;
    vi.spyOn(store, "saveAccount").mockImplementationOnce(async (...args) => {
      await disconnect();
      return saveAccount(...args);
    });
    const linked = await account(await link(player, body, keys));
    expect(linked).toMatchObject({
      verification: "pending",
      skillLevel: null,
      displayName: "live_entry",
    });

    await connect();
    vi.spyOn(store, "markVerified").mockImplementationOnce(async (...args) => {
      await disconnect();
      return markVerified(...args);
    });
    await expectError(
      await call(
        "/account/game-accounts/faceit/verify",
        player,
        "POST",
        undefined,
        keys,
      ),
      409,
      "GAME_ACCOUNT_FACEIT_LINK_REQUIRED",
    );
    expect(await publicAccounts(player)).toEqual([]);

    await connect();
    expect(await account(await link(player, body, keys))).toMatchObject({
      verification: "verified",
    });
  });

  it("never verifies or syncs live rows through a sandbox when keys are absent", async () => {
    const player = await register("KeysRemoved");
    steamProvider();
    expect((await link(player, steamLink, steamKeys)).status).toBe(201);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({
          puuid: "synthetic-puuid",
          gameName: "Live Duelist",
          tagLine: "EUW",
        }),
      ),
    );
    expect(
      (
        await link(
          player,
          { provider: "riot", identifier: "Live Duelist#EUW" },
          { RIOT_API_KEY: "synthetic-riot" },
        )
      ).status,
    ).toBe(201);
    for (const provider of ["steam", "riot"] as const) {
      for (const action of ["verify", "sync"]) {
        await expectError(
          await call(
            `/account/game-accounts/${provider}/${action}`,
            player,
            "POST",
          ),
          503,
          "SERVICE_UNAVAILABLE",
        );
      }
      expect(
        await store.findOwn(env.DB, player.account.id, provider),
      ).toMatchObject({ source: "live", verification: "pending" });
    }
    expect(await publicAccounts(player)).toEqual([]);
  });

  it("requires a fresh link when a sandbox account changes to live mode", async () => {
    const steam = steamProvider();
    const claimant = await register("SandboxClaimant");
    const sandbox = await account(await link(claimant, steamLink));
    expect(sandbox.externalId).not.toBe(steamId);
    await expectError(
      await steamAction(claimant, "verify"),
      409,
      "GAME_ACCOUNT_RELINK_REQUIRED",
    );
    const sandboxVerified = await call(
      "/account/game-accounts/steam/verify",
      claimant,
      "POST",
    );
    expect(await account(sandboxVerified)).toMatchObject({
      source: "sandbox",
      verification: "verified",
    });

    await expectError(
      await steamAction(claimant, "verify"),
      409,
      "GAME_ACCOUNT_RELINK_REQUIRED",
    );
    await expectError(
      await steamAction(claimant, "sync"),
      409,
      "GAME_ACCOUNT_RELINK_REQUIRED",
    );
    expect(steam.requests).toEqual([]);
    const relinked = await account(await link(claimant, steamLink, steamKeys));
    expect(relinked).toMatchObject({
      source: "live",
      verification: "pending",
      externalId: steamId,
      verifiedAt: null,
    });
    expect(await publicAccounts(claimant)).toEqual([]);

    const owner = await register("RealSteamOwner");
    const linked = await link(owner, steamLink, steamKeys);
    expect(linked.status).toBe(201);
    steam.profile.personaname = `Real Owner ${(await account(linked)).verificationCode}`;
    expect(await account(await steamAction(owner, "verify"))).toMatchObject({
      source: "live",
      verification: "verified",
    });
  });
});
