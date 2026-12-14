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
  return ((await response.json()) as GameAccountResponse).account;
}

afterEach(() => vi.unstubAllGlobals());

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
    expect(linked.verificationCode).toMatch(/^CGP-[0-9A-F]{6}$/);
    expect(linked.skillLevel).toBe(faceitLevel(linked.elo!));

    const again = await account(
      await link(player, { provider: "faceit", identifier: "demo_entry" }),
    );
    expect(again.elo).toBe(linked.elo);

    const publicPath = `/players/${player.account.id}/game-accounts`;
    const hidden = (await (
      await call(publicPath)
    ).json()) as PlayerGameAccountsResponse;
    expect(hidden.accounts).toEqual([]);

    const verified = await call(
      "/account/game-accounts/faceit/verify",
      player,
      "POST",
    );
    expect(verified.status).toBe(200);
    expect(await account(verified)).toMatchObject({ verification: "verified" });

    const visible = (await (
      await call(publicPath)
    ).json()) as PlayerGameAccountsResponse;
    expect(visible.accounts).toHaveLength(1);
    expect(visible.accounts[0]).not.toHaveProperty("externalId");
    expect(visible.accounts[0]).not.toHaveProperty("verificationCode");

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

  it("verifies Steam ownership with a code in the profile name", async () => {
    const steamId = "76561198000000042";
    let persona = "Live Awper";
    const requests: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const request = new Request(input, init);
        expect(request.redirect).toBe("manual");
        const url = new URL(request.url);
        requests.push(url.pathname);
        expect(url.searchParams.get("key")).toBe("synthetic-steam");
        if (url.pathname.includes("ResolveVanityURL"))
          return Response.json({ response: { success: 1, steamid: steamId } });
        if (url.pathname.includes("GetPlayerSummaries"))
          return Response.json({
            response: { players: [{ steamid: steamId, personaname: persona }] },
          });
        if (url.pathname.includes("GetOwnedGames"))
          return Response.json({
            response: { games: [{ appid: 730, playtime_forever: 90000 }] },
          });
        return new Response(null, { status: 404 });
      }),
    );
    const keys = { STEAM_API_KEY: "synthetic-steam" };
    const player = await register("LiveSteam");
    const created = await link(
      player,
      { provider: "steam", identifier: "live_awper" },
      keys,
    );
    expect(created.status).toBe(201);
    const linked = await account(created);
    expect(linked).toMatchObject({
      externalId: steamId,
      displayName: "Live Awper",
      playHours: 1500,
      source: "live",
      verification: "pending",
    });

    const missing = await call(
      "/account/game-accounts/steam/verify",
      player,
      "POST",
      undefined,
      keys,
    );
    expect(missing.status).toBe(409);
    expect(await missing.json()).toEqual({
      error: { code: "GAME_ACCOUNT_CODE_MISSING" },
    });

    persona = `Live Awper ${linked.verificationCode}`;
    const verified = await call(
      "/account/game-accounts/steam/verify",
      player,
      "POST",
      undefined,
      keys,
    );
    expect(verified.status).toBe(200);
    expect(await account(verified)).toMatchObject({ verification: "verified" });
    expect(requests).toContain("/ISteamUser/ResolveVanityURL/v1/");
  });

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

  it("does not carry sandbox verification into live data", async () => {
    const steamId = "76561198000000077";
    let persona = "Real Owner";
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = new URL(new Request(input).url);
        if (url.pathname.includes("GetPlayerSummaries"))
          return Response.json({
            response: { players: [{ steamid: steamId, personaname: persona }] },
          });
        if (url.pathname.includes("GetOwnedGames"))
          return Response.json({ response: { games: [] } });
        return new Response(null, { status: 404 });
      }),
    );
    const keys = { STEAM_API_KEY: "synthetic-steam" };
    const claimant = await register("SandboxClaimant");
    await link(claimant, { provider: "steam", identifier: steamId });
    const sandboxVerified = await call(
      "/account/game-accounts/steam/verify",
      claimant,
      "POST",
    );
    expect(await account(sandboxVerified)).toMatchObject({
      source: "sandbox",
      verification: "verified",
    });

    const latecomer = await register("SandboxLatecomer");
    await link(latecomer, { provider: "steam", identifier: "sandbox_only" });
    const stale = await call(
      "/account/game-accounts/steam/verify",
      latecomer,
      "POST",
      undefined,
      keys,
    );
    expect(await stale.json()).toEqual({
      error: { code: "GAME_ACCOUNT_SYNC_REQUIRED" },
    });

    const synced = await call(
      "/account/game-accounts/steam/sync",
      claimant,
      "POST",
      undefined,
      keys,
    );
    expect(await account(synced)).toMatchObject({
      source: "live",
      verification: "pending",
      verifiedAt: null,
    });

    const owner = await register("RealSteamOwner");
    const linked = await link(
      owner,
      { provider: "steam", identifier: steamId },
      keys,
    );
    expect(linked.status).toBe(201);
    persona = `Real Owner ${(await account(linked)).verificationCode}`;
    const verified = await call(
      "/account/game-accounts/steam/verify",
      owner,
      "POST",
      undefined,
      keys,
    );
    expect(await account(verified)).toMatchObject({
      source: "live",
      verification: "verified",
    });
  });
});
