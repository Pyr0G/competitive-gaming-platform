import { afterEach, describe, expect, it, vi } from "vitest";
import {
  applyD1Migrations,
  createExecutionContext,
  reset,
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

async function publicAccounts(
  player: Client,
  extra: Record<string, string> = {},
) {
  const response = await call(
    `/players/${player.account.id}/game-accounts`,
    undefined,
    "GET",
    undefined,
    extra,
  );
  expect(response.status).toBe(200);
  return ((await response.json()) as PlayerGameAccountsResponse).accounts;
}

async function expectError(response: Response, status: number, code: string) {
  expect(response.status).toBe(status);
  expect(await response.json()).toEqual({ error: { code } });
}

const steamKeys = {
  STEAM_API_KEY: "synthetic-steam",
  STEAM_STORAGE_COUNTRIES: "PL,DE",
};
const consent = { consent: true, countries: ["DE", "PL"] };
const steamId = "76561198000000042";
const steamLink = { provider: "steam", identifier: "live_awper" };
const steamBase = "/account/game-accounts/steam";
const endpoint = "https://steamcommunity.com/openid/login";
const ns = "http://specs.openid.net/auth/2.0";

function steamAction(player: Client, action: "sync" | "verify") {
  return call(`${steamBase}/${action}`, player, "POST", undefined, steamKeys);
}

async function beginSteam(player: Client) {
  const started = await call(
    `${steamBase}/start`,
    player,
    "POST",
    consent,
    steamKeys,
  );
  expect(started.status).toBe(200);
  const url = new URL(((await started.json()) as { url: string }).url);
  expect(url.origin + url.pathname).toBe(endpoint);
  expect(url.searchParams.get("openid.mode")).toBe("checkid_setup");
  expect(url.searchParams.get("openid.realm")).toBe(origin + "/");
  const callback = new URL(url.searchParams.get("openid.return_to")!);
  expect(callback.origin).toBe(origin);
  expect(callback.pathname).toBe(`/api${steamBase}/callback`);
  const query = callback.searchParams;
  const identity = `https://steamcommunity.com/openid/id/${steamId}`;
  const parameters = {
    ns,
    mode: "id_res",
    op_endpoint: endpoint,
    claimed_id: identity,
    identity,
    return_to: callback.href,
    response_nonce: new Date().toISOString().slice(0, 19) + "Zopaque",
    assoc_handle: "test",
    signed:
      "op_endpoint,claimed_id,identity,return_to,response_nonce,assoc_handle",
    sig: "synthetic",
  };
  for (const [k, v] of Object.entries(parameters)) query.set(`openid.${k}`, v);
  return query;
}

async function finishSteam(
  player: Client,
  query: URLSearchParams,
  extra: Record<string, string> = steamKeys,
) {
  const response = await call(
    `${steamBase}/callback?${query}`,
    player,
    "GET",
    undefined,
    extra,
  );
  expect(response.status).toBe(303);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  return response.headers.get("Location");
}

function outcome(status: string) {
  return `/settings?steam=${status}#settings-game-accounts`;
}

async function liveSteam(player: Client) {
  expect(await finishSteam(player, await beginSteam(player))).toBe(
    outcome("linked"),
  );
  return (await store.findOwn(env.DB, player.account.id, "steam"))!;
}

function steamProvider() {
  const fixture = {
    profile: { steamid: steamId, personaname: "Live Awper" },
    valid: true,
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
      if (request.url === endpoint) {
        expect(request.method).toBe("POST");
        expect(request.headers.has("x-webapi-key")).toBe(false);
        const fields = await request.formData();
        expect(fields.get("openid.mode")).toBe("check_authentication");
        expect(fields.get("openid.sig")).toBe("synthetic");
        expect(fields.has("state")).toBe(false);
        return new Response(`ns:${ns}\nis_valid:${fixture.valid}\n`);
      }
      expect(url.origin).toBe("https://api.steampowered.com");
      expect(request.headers.get("x-webapi-key")).toBe(steamKeys.STEAM_API_KEY);
      if (url.pathname.includes("GetPlayerSummaries")) {
        await fixture.onSummary();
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
      steamCountries: [],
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
    expect(linked).not.toHaveProperty("verificationCode");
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
  it("upgrades 0042 without treating a previous link as consent or retaining shared Steam data", async () => {
    const index = env.TEST_MIGRATIONS.findIndex(({ name }) =>
      name.startsWith("0043_steam_consent"),
    );
    expect(index).toBeGreaterThan(0);
    await reset();
    await applyD1Migrations(env.DB, env.TEST_MIGRATIONS.slice(0, index));
    const player = await register("LegacySteam");
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO player_game_accounts
          (id,user_id,provider,game,lookup,external_id,display_name,verification,source,synced_at,verified_at)
          VALUES ('link',?,'steam','cs2','demo',?,'Demo','verified','live','2025-01-01','2025-01-01')`,
      ).bind(player.account.id, steamId),
      env.DB.prepare(
        `INSERT INTO integration_cache VALUES
          ('steam','account:demo','live','{}','2025-01-01','2025-01-02'),
          ('faceit','account:demo','live','{}','2025-01-01','2025-01-02')`,
      ),
    ]);
    await applyD1Migrations(env.DB, env.TEST_MIGRATIONS.slice(index));
    expect(
      (await env.DB.prepare("SELECT provider FROM integration_cache").all())
        .results,
    ).toEqual([{ provider: "faceit" }]);
    expect(await publicAccounts(player, steamKeys)).toEqual([]);
    await expectError(
      await steamAction(player, "sync"),
      409,
      "GAME_ACCOUNT_RELINK_REQUIRED",
    );
    expect((await call(steamBase, player, "DELETE")).status).toBe(200);
    expect(
      (await env.DB.prepare("PRAGMA foreign_key_check").all()).results,
    ).toEqual([]);
  });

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

  it("requires a precise country disclosure and an explicit request before leaving CGP", async () => {
    const fixture = steamProvider();
    const player = await register("SteamPrivacy");
    const start = `${steamBase}/start`;
    const privacy = async (extra: Record<string, string>) =>
      (await call("/steam/privacy", undefined, "GET", undefined, extra)).json();
    expect(await privacy(steamKeys)).toEqual({ countries: consent.countries });
    for (const entry of ["", "EU", "PL,ZZ", "PL,", "unknown"]) {
      const bad = { ...steamKeys, STEAM_STORAGE_COUNTRIES: entry };
      expect(await privacy(bad)).toEqual({ countries: [] });
      expect((await call(start, player, "POST", consent, bad)).status).toBe(
        503,
      );
    }
    expect((await call(start, player, "POST", consent)).status).toBe(503);
    expect(
      (await call(start, undefined, "POST", consent, steamKeys)).status,
    ).toBe(401);
    expect(
      (
        await call(
          start,
          { ...player, csrf: "invalid" },
          "POST",
          consent,
          steamKeys,
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await call(
          start,
          player,
          "POST",
          { ...consent, consent: false },
          steamKeys,
        )
      ).status,
    ).toBe(400);
    expect(
      (
        await call(
          start,
          player,
          "POST",
          { ...consent, countries: ["US"] },
          steamKeys,
        )
      ).status,
    ).toBe(409);
    await expectError(
      await link(player, steamLink, steamKeys),
      409,
      "GAME_ACCOUNT_RELINK_REQUIRED",
    );
    expect(fixture.requests).toEqual([]);
  });

  it("accepts only a confirmed Steam account and displays fresh, consented data until unlink", async () => {
    const steam = steamProvider();
    const player = await register("LiveSteam");
    const query = await beginSteam(player);
    expect(steam.requests).toEqual([]);
    expect(await finishSteam(player, query)).toBe(outcome("linked"));
    expect(await finishSteam(player, query)).toBe(outcome("invalid"));
    expect(steam.requests).toHaveLength(3);
    const listed = await call(
      "/account/game-accounts",
      player,
      "GET",
      undefined,
      steamKeys,
    );
    expect(await listed.json()).toMatchObject({
      steamCountries: consent.countries,
      modes: { steam: "live", riot: "sandbox" },
      accounts: [
        {
          externalId: steamId,
          lookup: steamId,
          source: "live",
          verification: "verified",
          playHours: 1500,
        },
      ],
    });
    steam.profile.personaname = "New name";
    expect(await account(await steamAction(player, "sync"))).toMatchObject({
      displayName: "New name",
    });
    const visible = await publicAccounts(player, steamKeys);
    expect(visible).toMatchObject([
      { displayName: "New name", playHours: 1500 },
    ]);
    expect(visible[0]).not.toHaveProperty("externalId");
    expect(visible[0]).not.toHaveProperty("steam_policy");
    expect(
      await env.DB.prepare(
        "SELECT 1 FROM integration_cache WHERE provider='steam'",
      ).first(),
    ).toBeNull();
    expect(
      (await call(steamBase, player, "DELETE", undefined, steamKeys)).status,
    ).toBe(200);
    expect(await publicAccounts(player, steamKeys)).toEqual([]);
    expect(await store.findOwn(env.DB, player.account.id, "steam")).toBeNull();
  });

  it("binds the request to one session, deadline, storage policy and owner", async () => {
    const steam = steamProvider();
    const first = await register("FirstSteam");
    const second = await register("OtherSteam");
    const stale = await beginSteam(first);
    const current = await beginSteam(first);
    expect(await finishSteam(first, stale)).toBe(outcome("invalid"));
    expect(await finishSteam(second, current)).toBe(outcome("invalid"));
    expect(
      await finishSteam(first, current, {
        ...steamKeys,
        STEAM_STORAGE_COUNTRIES: "US",
      }),
    ).toBe(outcome("invalid"));
    await env.DB.prepare(
      "UPDATE steam_link_requests SET expires_at = '2000-01-01'",
    ).run();
    expect(await finishSteam(first, current)).toBe(outcome("invalid"));
    const cancel = await beginSteam(first);
    cancel.set("openid.mode", "cancel");
    expect(await finishSteam(first, cancel)).toBe(outcome("cancelled"));
    expect(steam.requests).toEqual([]);
    await liveSteam(first);
    expect(await finishSteam(second, await beginSteam(second))).toBe(
      outcome("taken"),
    );
    expect(await publicAccounts(second, steamKeys)).toEqual([]);
  });

  it("rejects malformed or unconfirmed assertions before any Steam Web API lookup", async () => {
    const steam = steamProvider();
    const player = await register("SteamProof");
    for (const [key, value] of [
      ["op_endpoint", "https://example.com/"],
      ["claimed_id", "https://steamcommunity.com/openid/id/76561198000000043"],
      ["signed", "identity,op_endpoint"],
      ["response_nonce", "2020-01-01T00:00:00Zopaque"],
      ["return_to", origin + "/wrong"],
    ]) {
      const assertion = await beginSteam(player);
      assertion.set("openid." + key, value);
      expect(await finishSteam(player, assertion)).toBe(outcome("invalid"));
    }
    const duplicate = await beginSteam(player);
    duplicate.append("openid.mode", "id_res");
    expect(await finishSteam(player, duplicate)).toBe(outcome("invalid"));
    expect(steam.requests).toEqual([]);
    steam.valid = false;
    const rejected = await beginSteam(player);
    expect(await finishSteam(player, rejected)).toBe(outcome("invalid"));
    steam.valid = true;
    expect(await finishSteam(player, rejected)).toBe(outcome("invalid"));
    expect(steam.requests).toEqual(["/openid/login"]);
    expect(await store.findOwn(env.DB, player.account.id, "steam")).toBeNull();
  });

  it("keeps the previous playtime and timestamp when the Steam games request fails", async () => {
    const steam = steamProvider();
    const player = await register("SteamPlaytime");
    const linked = await liveSteam(player);
    steam.gamesAvailable = false;
    await expectError(
      await steamAction(player, "sync"),
      503,
      "SERVICE_UNAVAILABLE",
    );
    const row = await store.findOwn(env.DB, player.account.id, "steam");
    expect(row).toMatchObject({
      play_hours: 1500,
      synced_at: linked.synced_at,
    });
  });

  it("hides older links and blocks refresh after the storage policy changes", async () => {
    const steam = steamProvider();
    const player = await register("SteamPolicy");
    await liveSteam(player);
    const different = { ...steamKeys, STEAM_STORAGE_COUNTRIES: "PL" };
    expect(await publicAccounts(player, different)).toEqual([]);
    const own = await call(
      "/account/game-accounts",
      player,
      "GET",
      undefined,
      different,
    );
    expect(await own.json()).toMatchObject({
      accounts: [{ steamRelinkRequired: true }],
    });
    await expectError(
      await call(steamBase + "/sync", player, "POST", undefined, different),
      409,
      "GAME_ACCOUNT_RELINK_REQUIRED",
    );
    await env.DB.prepare(
      "UPDATE player_game_accounts SET steam_policy=NULL",
    ).run();
    expect(await publicAccounts(player, steamKeys)).toEqual([]);
    await expectError(
      await steamAction(player, "verify"),
      409,
      "GAME_ACCOUNT_RELINK_REQUIRED",
    );
    await expectError(
      await steamAction(player, "sync"),
      409,
      "GAME_ACCOUNT_RELINK_REQUIRED",
    );
    expect(steam.requests).toHaveLength(3);
    expect((await call(steamBase, player, "DELETE")).status).toBe(200);
  });

  it("cannot resurrect a Steam account unlinked during synchronization", async () => {
    const steam = steamProvider();
    const player = await register("SteamRelink");
    await liveSteam(player);
    steam.onSummary = async () => {
      await call(steamBase, player, "DELETE");
    };
    await expectError(
      await steamAction(player, "sync"),
      409,
      "GAME_ACCOUNT_CHANGED",
    );
    expect(await store.findOwn(env.DB, player.account.id, "steam")).toBeNull();
  });

  it.each(["link", "sync"])(
    "does not commit a Steam %s after session revocation",
    async (action) => {
      const steam = steamProvider();
      const player = await register("SteamRevocation");
      if (action === "sync") await liveSteam(player);
      steam.profile.personaname = "Changed";
      steam.onSummary = async () => {
        await env.DB.prepare("DELETE FROM sessions WHERE user_id = ?")
          .bind(player.account.id)
          .run();
      };
      if (action === "link") {
        expect(await finishSteam(player, await beginSteam(player))).toBe(
          outcome("invalid"),
        );
        expect(
          await store.findOwn(env.DB, player.account.id, "steam"),
        ).toBeNull();
      } else {
        await expectError(
          await steamAction(player, "sync"),
          401,
          "UNAUTHENTICATED",
        );
        expect(
          await store.findOwn(env.DB, player.account.id, "steam"),
        ).toMatchObject({ display_name: "Live Awper" });
      }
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
    await liveSteam(player);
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
      ).toMatchObject({
        source: "live",
        verification: provider === "steam" ? "verified" : "pending",
      });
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
    await expectError(
      await link(claimant, steamLink, steamKeys),
      409,
      "GAME_ACCOUNT_RELINK_REQUIRED",
    );
    expect((await call(steamBase, claimant, "DELETE")).status).toBe(200);
    expect(await liveSteam(claimant)).toMatchObject({
      source: "live",
      verification: "verified",
      external_id: steamId,
    });
  });
});
