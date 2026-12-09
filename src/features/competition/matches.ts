import { hashString } from "../../components/art/hash";
import {
  findShowcaseTournament,
  showcaseMatches,
} from "../showcase/tournaments";
import type { Game } from "../showcase/types";
import {
  bestOf,
  buildBracket,
  buildRoundRobin,
  isRoundRobin,
  parseMatchId,
  roundLabelKey,
  type MatchState,
} from "./bracket";

export interface MatchView {
  id: string;
  tournamentId: string;
  teamA: string | null;
  teamB: string | null;
  scoreA: number | null;
  scoreB: number | null;
  winner: string | null;
  state: MatchState;
  kind: "maps" | "rounds";
  bestOf: number;
  startsAt: string;
  map: string | null;
  round: number;
  label: "final" | "semi" | "quarter" | "round" | "group" | "featured";
}

export interface MapResult {
  map: string;
  scoreA: number;
  scoreB: number;
  winner: "a" | "b";
}

const mapPools: Record<Game, string[]> = {
  cs2: ["Mirage", "Inferno", "Nuke", "Ancient", "Anubis", "Dust II", "Vertigo"],
  valorant: ["Ascent", "Bind", "Haven", "Split", "Lotus", "Sunset", "Icebox"],
};

export function matchStart(startsAt: string, round: number, index: number) {
  const start = Date.parse(startsAt) + round * 3 * 3600000 + index * 2700000;
  return new Date(start).toISOString();
}

export function resolveMatch(id: string): MatchView | null {
  const featured = showcaseMatches.find((item) => item.id === id);
  if (featured) {
    return {
      id: featured.id,
      tournamentId: featured.tournamentId,
      teamA: featured.teamA,
      teamB: featured.teamB,
      scoreA: featured.status === "upcoming" ? null : featured.scoreA,
      scoreB: featured.status === "upcoming" ? null : featured.scoreB,
      winner:
        featured.status === "finished"
          ? featured.scoreA > featured.scoreB
            ? featured.teamA
            : featured.teamB
          : null,
      state: featured.status,
      kind: "rounds",
      bestOf: 1,
      startsAt: featured.startsAt,
      map: featured.map,
      round: 0,
      label: "featured",
    };
  }
  const parsed = parseMatchId(id);
  if (!parsed) return null;
  const tournament = findShowcaseTournament(parsed.tournamentId);
  if (!tournament) return null;
  const maps = bestOf(tournament.format.en);
  if (isRoundRobin(tournament.format.en)) {
    const match = buildRoundRobin(tournament).matches.find(
      (item) => item.id === id,
    );
    if (!match) return null;
    return {
      id,
      tournamentId: tournament.id,
      teamA: match.a.teamId,
      teamB: match.b.teamId,
      scoreA: match.a.score,
      scoreB: match.b.score,
      winner: match.winner,
      state: match.state,
      kind: "maps",
      bestOf: maps,
      startsAt: matchStart(tournament.startsAt, match.round, match.index),
      map: null,
      round: match.round,
      label: "group",
    };
  }
  const bracket = buildBracket(tournament);
  const match = bracket.rounds[parsed.round]?.[parsed.index];
  if (!match) return null;
  return {
    id,
    tournamentId: tournament.id,
    teamA: match.a.teamId,
    teamB: match.b.teamId,
    scoreA: match.a.score,
    scoreB: match.b.score,
    winner: match.winner,
    state: match.state,
    kind: "maps",
    bestOf: maps,
    startsAt: matchStart(tournament.startsAt, match.round, match.index),
    map: null,
    round: match.round,
    label: roundLabelKey(match.round, bracket.rounds.length),
  };
}

export function mapResults(match: MatchView): MapResult[] {
  if (match.kind !== "maps" || match.scoreA === null || match.scoreB === null)
    return [];
  const tournament = findShowcaseTournament(match.tournamentId);
  const pool = mapPools[tournament?.game ?? "cs2"];
  const total = match.scoreA + match.scoreB;
  const remaining = { a: match.scoreA, b: match.scoreB };
  const results: MapResult[] = [];
  const offset = hashString(match.id) % pool.length;
  for (let index = 0; index < total; index++) {
    const roll =
      hashString(`${match.id}:${index}`) % (remaining.a + remaining.b);
    const winner = roll < remaining.a ? "a" : "b";
    remaining[winner]--;
    const loserScore = 5 + (hashString(`${match.id}:${index}:s`) % 8);
    results.push({
      map: pool[(offset + index) % pool.length],
      scoreA: winner === "a" ? 13 : loserScore,
      scoreB: winner === "b" ? 13 : loserScore,
      winner,
    });
  }
  return results;
}
