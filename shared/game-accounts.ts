import type { Game } from "./contracts";

export const gameAccountProviders = ["faceit", "steam", "riot"] as const;
export type GameAccountProvider = (typeof gameAccountProviders)[number];

export const riotRegions = ["europe", "americas", "asia"] as const;
export type RiotRegion = (typeof riotRegions)[number];

export type GameAccountVerification = "pending" | "verified";
export type GameAccountSource = "live" | "sandbox";

export const providerGames: Record<GameAccountProvider, Game> = {
  faceit: "cs2",
  steam: "cs2",
  riot: "valorant",
};

export interface PublicGameAccount {
  provider: GameAccountProvider;
  game: Game;
  displayName: string;
  elo: number | null;
  skillLevel: number | null;
  rankLabel: string | null;
  playHours: number | null;
  verification: GameAccountVerification;
  source: GameAccountSource;
  syncedAt: string;
}

export interface OwnGameAccount extends PublicGameAccount {
  lookup: string;
  region: RiotRegion | null;
  externalId: string;
  steamRelinkRequired?: boolean;
  verifiedAt: string | null;
  linkedAt: string;
}

export interface OwnGameAccountsResponse {
  steamCountries?: string[];
  accounts: OwnGameAccount[];
  modes: Record<GameAccountProvider, GameAccountSource>;
}

export interface GameAccountResponse {
  account: OwnGameAccount;
}

export interface PlayerGameAccountsResponse {
  accounts: PublicGameAccount[];
}

export interface LinkGameAccountRequest {
  provider: GameAccountProvider;
  identifier: string;
  region?: RiotRegion;
}

export const faceitLevelFloors = [
  0, 501, 751, 901, 1051, 1201, 1351, 1531, 1751, 2001,
] as const;

export function faceitLevel(elo: number): number {
  let level = 1;
  faceitLevelFloors.forEach((floor, index) => {
    if (elo >= floor) level = index + 1;
  });
  return level;
}

export const valorantTiers = [
  "Iron",
  "Bronze",
  "Silver",
  "Gold",
  "Platinum",
  "Diamond",
  "Ascendant",
  "Immortal",
  "Radiant",
] as const;

export function valorantLevel(rankLabel: string): number | null {
  const tier = valorantTiers.findIndex((name) => rankLabel.startsWith(name));
  if (tier < 0) return null;
  const division = Number(rankLabel.split(" ")[1] ?? 3);
  const step = tier * 3 + Math.min(Math.max(division, 1), 3);
  return Math.min(10, Math.max(1, Math.ceil((step / 25) * 10)));
}

export function accountLevel(account: PublicGameAccount): number | null {
  if (account.skillLevel != null) return account.skillLevel;
  if (account.rankLabel) return valorantLevel(account.rankLabel);
  return null;
}
