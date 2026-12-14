import { z } from "zod";
import {
  faceitLevel,
  valorantTiers,
  type GameAccountProvider,
  type RiotRegion,
} from "../shared/game-accounts";
import type { Game } from "../shared/contracts";
import { fail, now, type Bindings } from "./core";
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

export const providerDisplayName = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .regex(/^[^\p{C}]+$/u);

const faceitPlayer = z.object({
  player_id: z.string().min(1).max(128),
  nickname: providerDisplayName,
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

export async function lookupProfile(
  env: Bindings,
  lookup: AccountLookup,
  refresh = false,
): Promise<ProviderResult<ProviderProfile>> {
  if (lookup.provider === "steam") {
    if (providerKey(env, "steam")) fail(503, "SERVICE_UNAVAILABLE");
    return {
      data: profileSchema.parse(sandboxProfile(lookup)),
      source: "sandbox",
      fetchedAt: now(),
    };
  }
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
        : liveRiot(lookup.identifier, region, key),
  });
}
