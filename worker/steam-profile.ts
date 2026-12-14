import { z } from "zod";
import { fail, now, type Bindings } from "./core";
import {
  providerDisplayName,
  steamIdPattern,
  type ProviderProfile,
} from "./game-account-providers";
import { providerJson, providerKey, type ProviderResult } from "./integrations";

const steamSummaries = z.object({
  response: z.object({
    players: z.tuple([
      z.object({
        steamid: z.string(),
        personaname: providerDisplayName
          .transform((name) => name.replace(/CGP-[0-9A-F]{12}/gi, " ").trim())
          .pipe(z.string().min(1)),
      }),
    ]),
  }),
});

const steamGames = z.object({
  response: z
    .strictObject({
      game_count: z.number().int().optional(),
      games: z
        .array(
          z.object({
            appid: z.literal(730),
            playtime_forever: z.number().int().min(0).max(12000000).optional(),
          }),
        )
        .max(1)
        .optional(),
    })
    .refine(
      ({ game_count, games }) =>
        game_count === undefined || game_count === (games?.length ?? 0),
    ),
});

const hourlyCallLimit = 100000 / 25;

async function steamRequest<T>(
  db: D1Database,
  key: string,
  url: URL,
  schema: z.ZodType<T>,
) {
  const slot = await db
    .prepare(
      `INSERT INTO rate_limits (key, count, reset_at)
       VALUES ('steam:web-api', 1, (unixepoch() / 3600 + 1) * 3600)
       ON CONFLICT(key) DO UPDATE SET
         count = CASE WHEN reset_at <= unixepoch() THEN 1 ELSE count + 1 END,
         reset_at = excluded.reset_at
       WHERE reset_at <= unixepoch() OR count < ?
       RETURNING count`,
    )
    .bind(hourlyCallLimit)
    .first()
    .catch(() => fail(503, "SERVICE_UNAVAILABLE"));
  if (!slot) fail(429, "RATE_LIMITED");
  try {
    const body = await providerJson(url.href, {
      headers: { "x-webapi-key": key },
      cache: "no-store",
    });
    return schema.parse(body);
  } catch {
    fail(503, "SERVICE_UNAVAILABLE");
  }
}

export async function fetchSteamProfile(
  env: Bindings,
  steamId: string,
): Promise<ProviderResult<ProviderProfile>> {
  const key = providerKey(env, "steam");
  if (!key || !steamIdPattern.test(steamId)) fail(503, "SERVICE_UNAVAILABLE");
  const summaryUrl = new URL(
    "https://api.steampowered.com/ISteamUser/GetPlayerSummaries/v2/",
  );
  summaryUrl.searchParams.set("steamids", steamId);
  const summary = await steamRequest(env.DB, key, summaryUrl, steamSummaries);
  const [player] = summary.response.players;
  if (player.steamid !== steamId) fail(503, "SERVICE_UNAVAILABLE");

  const gamesUrl = new URL(
    "https://api.steampowered.com/IPlayerService/GetOwnedGames/v1/",
  );
  gamesUrl.searchParams.set(
    "input_json",
    JSON.stringify({
      steamid: steamId,
      include_played_free_games: true,
      appids_filter: [730],
    }),
  );
  const games = await steamRequest(env.DB, key, gamesUrl, steamGames);
  const minutes = games.response.games?.[0]?.playtime_forever;
  return {
    data: {
      externalId: steamId,
      displayName: player.personaname,
      game: "cs2",
      elo: null,
      skillLevel: null,
      rankLabel: null,
      playHours: minutes === undefined ? null : Math.round(minutes / 60),
    },
    source: "live",
    fetchedAt: now(),
  };
}
