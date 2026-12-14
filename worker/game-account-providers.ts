import { z } from "zod";
import {
  faceitLevel,
  valorantTiers,
  type GameAccountProvider,
  type RiotRegion,
} from "../shared/game-accounts";
import type { Game } from "../shared/contracts";
import { fail, type Bindings } from "./core";
import {
  cachedProvider,
  hashSeed,
  providerJson,
  providerKey,
  seededRandom,
  type ProviderResult,
} from "./integrations";

export interface ProviderProfile {
  externalId: string;
  displayName: string;
  game: Game;
  elo: number | null;
  skillLevel: number | null;
  rankLabel: string | null;
  playHours: number | null;
}

export interface AccountLookup {
  provider: GameAccountProvider;
  identifier: string;
  region: RiotRegion | null;
}

const profileSchema = z.object({
  externalId: z.string().min(1).max(128),
  displayName: z.string().min(1).max(64),
  game: z.enum(["cs2", "valorant"]),
  elo: z.number().int().min(0).max(10000).nullable(),
  skillLevel: z.number().int().min(1).max(10).nullable(),
  rankLabel: z.string().min(1).max(40).nullable(),
  playHours: z.number().int().min(0).max(200000).nullable(),
});

const displayName = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .regex(/^[^\p{C}]+$/u);

const faceitPlayer = z.object({
  player_id: z.string().min(1).max(128),
  nickname: displayName,
  games: z
    .object({
      cs2: z
        .object({
          faceit_elo: z.number().int().min(0).max(10000).nullish(),
          skill_level: z.number().int().min(0).max(10).nullish(),
        })
        .nullish(),
    })
    .nullish(),
});

const steamVanity = z.object({
  response: z.object({ success: z.literal(1), steamid: z.string() }),
});

const steamSummaries = z.object({
  response: z.object({
    players: z
      .array(z.object({ steamid: z.string(), personaname: displayName }))
      .min(1),
  }),
});

const steamGames = z.object({
  response: z.object({
    games: z
      .array(
        z.object({
          appid: z.number(),
          playtime_forever: z.number().int().min(0),
        }),
      )
      .optional(),
  }),
});

const riotAccount = z.object({
  puuid: z.string().min(1).max(128),
  gameName: z.string().min(1).max(32),
  tagLine: z.string().min(1).max(8),
});

export const steamIdPattern = /^7656119\d{10}$/;
const profileTtl = 6 * 60 * 60;

export function normalizeIdentifier(
  provider: GameAccountProvider,
  value: string,
): string | null {
  const trimmed = value.trim();
  if (provider === "faceit")
    return /^[A-Za-z0-9_-]{2,32}$/.test(trimmed) ? trimmed : null;
  if (provider === "riot") {
    const match = /^([^#\p{C}]{3,16})#([A-Za-z0-9]{3,5})$/u.exec(trimmed);
    return match ? `${match[1].trim()}#${match[2]}` : null;
  }
  const url =
    /^https:\/\/steamcommunity\.com\/(id|profiles)\/([A-Za-z0-9_-]{2,32})\/?$/.exec(
      trimmed,
    );
  const candidate = url ? url[2] : trimmed;
  if (url?.[1] === "profiles" && !steamIdPattern.test(candidate)) return null;
  return /^[A-Za-z0-9_-]{2,32}$/.test(candidate) ? candidate : null;
}

function sandboxProfile(lookup: AccountLookup): ProviderProfile {
  const seed = `${lookup.provider}:${lookup.identifier.toLowerCase()}`;
  const random = seededRandom(seed);
  const hash = hashSeed(seed).toString(16).padStart(8, "0");
  if (lookup.provider === "faceit") {
    const elo = 700 + Math.round(random() * 2100);
    return {
      externalId: `sandbox-faceit-${hash}`,
      displayName: lookup.identifier,
      game: "cs2",
      elo,
      skillLevel: faceitLevel(elo),
      rankLabel: null,
      playHours: null,
    };
  }
  if (lookup.provider === "steam") {
    const steamId = steamIdPattern.test(lookup.identifier)
      ? lookup.identifier
      : `7656119${String(hashSeed(seed)).padStart(10, "0").slice(-10)}`;
    return {
      externalId: steamId,
      displayName: steamIdPattern.test(lookup.identifier)
        ? `Player ${steamId.slice(-4)}`
        : lookup.identifier,
      game: "cs2",
      elo: null,
      skillLevel: null,
      rankLabel: null,
      playHours: 120 + Math.round(random() * 3600),
    };
  }
  const tier = Math.min(
    valorantTiers.length - 1,
    Math.floor(random() * (valorantTiers.length - 1)),
  );
  const division = 1 + Math.floor(random() * 3);
  return {
    externalId: `sandbox-riot-${hash}`,
    displayName: lookup.identifier,
    game: "valorant",
    elo: null,
    skillLevel: null,
    rankLabel: `${valorantTiers[tier]} ${division}`,
    playHours: null,
  };
}

async function liveFaceit(identifier: string, key: string) {
  const url = new URL("https://open.faceit.com/data/v4/players");
  url.searchParams.set("nickname", identifier);
  const player = faceitPlayer.parse(
    await providerJson(url.href, {
      headers: { Authorization: `Bearer ${key}` },
    }),
  );
  const elo = player.games?.cs2?.faceit_elo ?? null;
  const level = player.games?.cs2?.skill_level;
  return {
    externalId: player.player_id.toLowerCase(),
    displayName: player.nickname,
    game: "cs2" as const,
    elo,
    skillLevel:
      level === 0 ? null : (level ?? (elo == null ? null : faceitLevel(elo))),
    rankLabel: null,
    playHours: null,
  };
}

function steamUrl(path: string, key: string, params: Record<string, string>) {
  const url = new URL(`https://api.steampowered.com/${path}`);
  url.search = new URLSearchParams({ key, ...params }).toString();
  return url.href;
}

async function steamPlayer(identifier: string, key: string) {
  let steamId = identifier;
  if (!steamIdPattern.test(identifier)) {
    const vanity = steamVanity.parse(
      await providerJson(
        steamUrl("ISteamUser/ResolveVanityURL/v1/", key, {
          vanityurl: identifier,
        }),
      ),
    );
    steamId = vanity.response.steamid;
  }
  if (!steamIdPattern.test(steamId)) throw new Error("Invalid Steam ID");
  const summaries = steamSummaries.parse(
    await providerJson(
      steamUrl("ISteamUser/GetPlayerSummaries/v2/", key, { steamids: steamId }),
    ),
  );
  const player = summaries.response.players[0];
  if (player.steamid !== steamId) throw new Error("Steam identity mismatch");
  return player;
}

export async function verifySteam(
  env: Bindings,
  identifier: string,
  externalId: string,
  code: string,
) {
  const key = providerKey(env, "steam");
  if (!key) fail(503, "SERVICE_UNAVAILABLE");
  const player = await steamPlayer(identifier, key).catch(() => null);
  if (!player) fail(503, "SERVICE_UNAVAILABLE");
  if (player.steamid !== externalId) fail(409, "GAME_ACCOUNT_CHANGED");
  if (!player.personaname.toUpperCase().includes(code))
    fail(409, "GAME_ACCOUNT_CODE_MISSING");
}

async function liveSteam(identifier: string, key: string, refresh: boolean) {
  const player = await steamPlayer(identifier, key);
  let playHours: number | null = null;
  try {
    const games = steamGames.parse(
      await providerJson(
        steamUrl("IPlayerService/GetOwnedGames/v1/", key, {
          steamid: player.steamid,
          include_played_free_games: "1",
          "appids_filter[0]": "730",
        }),
      ),
    );
    const cs2 = games.response.games?.find((game) => game.appid === 730);
    if (cs2)
      playHours = Math.min(200000, Math.round(cs2.playtime_forever / 60));
  } catch (error) {
    if (refresh) throw error;
  }
  return {
    externalId: player.steamid,
    displayName:
      player.personaname.replace(/CGP-[0-9A-F]{12}/gi, "").trim() || "Steam",
    game: "cs2" as const,
    elo: null,
    skillLevel: null,
    rankLabel: null,
    playHours,
  };
}

async function liveRiot(identifier: string, region: RiotRegion, key: string) {
  const [gameName, tagLine] = identifier.split("#");
  const account = riotAccount.parse(
    await providerJson(
      `https://${region}.api.riotgames.com/riot/account/v1/accounts/by-riot-id/${encodeURIComponent(gameName)}/${encodeURIComponent(tagLine)}`,
      { headers: { "X-Riot-Token": key } },
    ),
  );
  return {
    externalId: account.puuid,
    displayName: `${account.gameName}#${account.tagLine}`.slice(0, 64),
    game: "valorant" as const,
    elo: null,
    skillLevel: null,
    rankLabel: null,
    playHours: null,
  };
}

export function lookupProfile(
  env: Bindings,
  lookup: AccountLookup,
  refresh = false,
): Promise<ProviderResult<ProviderProfile>> {
  const region = lookup.region ?? "europe";
  return cachedProvider(env, {
    provider: lookup.provider,
    resource: `account:${lookup.provider === "riot" ? `${region}:` : ""}${lookup.identifier.toLowerCase()}`,
    ttlSeconds: profileTtl,
    schema: profileSchema,
    refresh: refresh ? "required" : false,
    sandbox: () => sandboxProfile(lookup),
    live: (key) =>
      lookup.provider === "faceit"
        ? liveFaceit(lookup.identifier, key)
        : lookup.provider === "steam"
          ? liveSteam(lookup.identifier, key, refresh)
          : liveRiot(lookup.identifier, region, key),
  });
}
