import type { RankTier } from "../../components/art/RankBadge";
import type { Game } from "../showcase/types";

export const lfgTiers: RankTier[] = [
  "bronze",
  "silver",
  "gold",
  "platinum",
  "diamond",
  "champion",
];

export interface LfgCandidate {
  game: Game;
  role: string;
  kind: "team" | "player";
  tier?: RankTier;
  postedHoursAgo?: number;
}

export interface LfgQuery {
  game: Game | "any";
  role: string;
  tier: RankTier | "any";
  kind: "team" | "player" | "any";
}

const tierPoints = [25, 15, 6];

export function matchScore(candidate: LfgCandidate, query: LfgQuery) {
  if (query.kind !== "any" && query.kind !== candidate.kind) return 0;
  if (query.game !== "any" && query.game !== candidate.game) return 0;
  let score = 15;
  score += query.game === "any" ? 10 : 20;
  if (!query.role) score += 15;
  else if (query.role === candidate.role) score += 30;
  if (query.tier === "any") score += 12;
  else if (!candidate.tier) score += 5;
  else {
    const distance = Math.abs(
      lfgTiers.indexOf(candidate.tier) - lfgTiers.indexOf(query.tier),
    );
    score += tierPoints[distance] ?? 0;
  }
  const age = candidate.postedHoursAgo;
  if (age !== undefined)
    score += age <= 6 ? 10 : age <= 24 ? 6 : age <= 72 ? 3 : 0;
  return Math.min(100, score);
}

export function rankByScore<T extends LfgCandidate>(
  candidates: T[],
  query: LfgQuery,
) {
  return candidates
    .map((candidate) => ({ candidate, score: matchScore(candidate, query) }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score);
}
