import { env } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";
import { lookupProfile } from "../worker/game-account-providers";
import { fetchSteamProfile } from "../worker/steam-profile";

const steamId = "76561198000000042";
const bindings = { ...env, STEAM_API_KEY: "synthetic-steam" };
const unavailable = { status: 503, message: "SERVICE_UNAVAILABLE" };
const limited = { status: 429, message: "RATE_LIMITED" };
const player = { steamid: steamId, personaname: "Demo cgp-123456abcdef" };
const summary = { response: { players: [player] } };
const owned = { game_count: 1, games: [{ appid: 730, playtime_forever: 94 }] };

function provider() {
  const request = vi.fn(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(new Request(input, init).url);
      if (url.pathname === "/ISteamUser/GetPlayerSummaries/v2/") {
        const steamid = url.searchParams.get("steamids");
        return Response.json({
          response: { players: [{ ...player, steamid }] },
        });
      }
      if (url.pathname === "/IPlayerService/GetOwnedGames/v1/") {
        return Response.json({ response: owned });
      }
      return new Response(null, { status: 404 });
    },
  );
  vi.stubGlobal("fetch", request);
  return request;
}

function usage() {
  return env.DB.prepare(
    "SELECT count, reset_at FROM rate_limits WHERE key = 'steam:web-api'",
  ).first<{ count: number; reset_at: number }>();
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Steam Web API profiles", () => {
  it("requests only the confirmed identity and CS2 using a header key", async () => {
    const request = provider();
    const profile = await fetchSteamProfile(bindings, steamId);
    expect(profile).toEqual({
      source: "live",
      fetchedAt: expect.any(String),
      data: {
        externalId: steamId,
        displayName: "Demo",
        game: "cs2",
        elo: null,
        skillLevel: null,
        rankLabel: null,
        playHours: 2,
      },
    });
    expect(request).toHaveBeenCalledTimes(2);
    const [players, games] = request.mock.calls.map(([input, init]) => {
      const call = new Request(input, init);
      expect(call.redirect).toBe("manual");
      expect(init?.cache).toBe("no-store");
      expect(call.headers.get("x-webapi-key")).toBe(bindings.STEAM_API_KEY);
      expect(call.url).not.toContain(bindings.STEAM_API_KEY);
      const url = new URL(call.url);
      expect(url.origin).toBe("https://api.steampowered.com");
      expect(url.searchParams.has("key")).toBe(false);
      return url;
    });
    expect(players.searchParams.get("steamids")).toBe(steamId);
    expect(JSON.parse(games.searchParams.get("input_json")!)).toEqual({
      steamid: steamId,
      include_played_free_games: true,
      appids_filter: [730],
    });
    const quota = await usage();
    expect(quota?.count).toBe(2);
    expect(quota!.reset_at % 3600).toBe(0);
    expect(
      await env.DB.prepare("SELECT * FROM integration_cache").first(),
    ).toBeNull();
  });

  it("rejects manual live lookup, missing keys and non-ID input before a request", async () => {
    const request = provider();
    const lookup = {
      provider: "steam" as const,
      identifier: steamId,
      region: null,
    };
    const sandbox = { ...env, STEAM_API_KEY: " " };
    await expect(lookupProfile(bindings, lookup)).rejects.toMatchObject(
      unavailable,
    );
    await expect(lookupProfile(sandbox, lookup)).resolves.toMatchObject({
      source: "sandbox",
    });
    await expect(fetchSteamProfile(sandbox, steamId)).rejects.toMatchObject(
      unavailable,
    );
    await expect(fetchSteamProfile(bindings, "demo")).rejects.toMatchObject(
      unavailable,
    );
    expect(request).not.toHaveBeenCalled();
    expect(await usage()).toBeNull();
  });

  it("keeps unavailable playtime distinct from reported zero hours", async () => {
    const request = provider();
    for (const [games, hours] of [
      [{}, null],
      [{ game_count: 0 }, null],
      [{ games: [{ appid: 730 }] }, null],
      [{ games: [{ appid: 730, playtime_forever: 0 }] }, 0],
    ] as const) {
      request.mockResolvedValueOnce(Response.json(summary));
      request.mockResolvedValueOnce(Response.json({ response: games }));
      const profile = await fetchSteamProfile(bindings, steamId);
      expect(profile.data.playHours).toBe(hours);
    }
  });

  it("requires one matching identity with a usable name before reading games", async () => {
    const request = provider();
    for (const players of [
      [],
      [player, player],
      [{ ...player, steamid: "76561198000000043" }],
      [{ ...player, personaname: "CGP-123456ABCDEF" }],
    ]) {
      request.mockResolvedValueOnce(Response.json({ response: { players } }));
      await expect(fetchSteamProfile(bindings, steamId)).rejects.toMatchObject(
        unavailable,
      );
    }
    expect(request).toHaveBeenCalledTimes(4);
    expect((await usage())?.count).toBe(4);
  });

  it("never substitutes a cached, partial or sample profile on errors", async () => {
    const request = provider();
    const { data } = await fetchSteamProfile(bindings, steamId);
    const payload = JSON.stringify({ ...data, displayName: "Stale" });
    await env.DB.prepare(
      `INSERT INTO integration_cache VALUES ('steam', ?, 'live', ?, '2026-01-01', '2099-01-01')`,
    )
      .bind(`account:${steamId}`, payload)
      .run();
    for (const failed of [
      new Response(null, { status: 503 }),
      new Response("bad json"),
      Response.json({ response: { error: "provider error" } }),
      Response.json({ response: { game_count: 1 } }),
      Response.json({
        response: { games: [{ appid: 730, playtime_forever: -1 }] },
      }),
      Response.json({
        response: { games: [{ appid: 42, playtime_forever: 100 }] },
      }),
    ]) {
      request.mockResolvedValueOnce(Response.json(summary));
      request.mockResolvedValueOnce(failed);
      await expect(fetchSteamProfile(bindings, steamId)).rejects.toMatchObject(
        unavailable,
      );
    }
    expect((await usage())?.count).toBe(14);
    expect(
      await env.DB.prepare("SELECT payload FROM integration_cache").first(
        "payload",
      ),
    ).toBe(payload);
  });

  it("shares the final request across concurrent callers and resets on expiry", async () => {
    const request = provider();
    await env.DB.prepare(
      "INSERT INTO rate_limits VALUES ('steam:web-api', 3999, unixepoch() + 3600)",
    ).run();
    await Promise.all(
      [steamId, "76561198000000043"].map(async (id) => {
        await expect(fetchSteamProfile(bindings, id)).rejects.toMatchObject(
          limited,
        );
      }),
    );
    expect(request).toHaveBeenCalledTimes(1);
    expect((await usage())?.count).toBe(4000);
    await env.DB.prepare(
      "UPDATE rate_limits SET reset_at = 0 WHERE key = 'steam:web-api'",
    ).run();
    await expect(fetchSteamProfile(bindings, steamId)).resolves.toMatchObject({
      source: "live",
    });
    expect((await usage())?.count).toBe(2);
  });
});
