import { hashString } from "../../components/art/hash";
import {
  findShowcaseTournament,
  showcaseTournaments,
} from "../showcase/tournaments";
import type { Game, ShowcaseMatch } from "../showcase/types";
import { roundLabelKey, tournamentSchedule, type MatchState } from "./bracket";

export interface MatchView {
  id: string;
  tournamentId: string;
  teamA: string | null;
  teamB: string | null;
  scoreA: number | null;
  scoreB: number | null;
  winner: string | null;
  state: MatchState;
  bestOf: number;
  startsAt: string;
  round: number;
  label: "final" | "semi" | "quarter" | "round" | "group";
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

function matchStart(startsAt: string, round: number, index: number) {
  const start = Date.parse(startsAt) + round * 3 * 3600000 + index * 2700000;
  return new Date(start).toISOString();
}

const schedules = new Map(
  showcaseTournaments.map((tournament) => [
    tournament.id,
    { tournament, ...tournamentSchedule(tournament) },
  ]),
);

export function findTournamentSchedule(id: string) {
  return schedules.get(id);
}

const matchViews = new Map<string, MatchView>();
export const showcaseMatches: ShowcaseMatch[] = [];

for (const { tournament, bracket, matches } of schedules.values()) {
  for (const match of matches) {
    const view: MatchView = {
      id: match.id,
      tournamentId: tournament.id,
      teamA: match.a.teamId,
      teamB: match.b.teamId,
      scoreA: match.a.score,
      scoreB: match.b.score,
      winner: match.winner,
      state: match.state,
      bestOf: tournament.bestOf,
      startsAt: matchStart(tournament.startsAt, match.round, match.index),
      round: match.round,
      label: bracket
        ? roundLabelKey(match.round, bracket.rounds.length)
        : "group",
    };
    matchViews.set(view.id, view);
    if (!match.bye && view.teamA && view.teamB && view.state !== "pending") {
      showcaseMatches.push({
        ...view,
        teamA: view.teamA,
        teamB: view.teamB,
        status: view.state,
      });
    }
  }
}

const legacyMatchIds = new Map([
  ["m1", "winter-cup~r1~m1"],
  ["m2", "winter-cup~r1~m2"],
  ["m3", "sunday-micro~r3~m1"],
  ["m4", "winter-cup~r1~m3"],
  ["m5", "sunday-micro~r3~m2"],
  ["m6", "winter-cup~r1~m4"],
  ["m7", "winter-cup~r2~m1"],
  ["sunday-micro~r2~m3", "sunday-micro~r1~m1"],
  ["sunday-micro~r2~m4", "sunday-micro~r1~m2"],
  ["sunday-micro~r3~m5", "sunday-micro~r2~m2"],
  ["sunday-micro~r3~m6", "sunday-micro~r3~m2"],
]);

export function resolveMatch(id: string) {
  return matchViews.get(legacyMatchIds.get(id) ?? id) ?? null;
}

export function mapResults(match: MatchView): MapResult[] {
  if (match.scoreA === null || match.scoreB === null) return [];
  const tournament = findShowcaseTournament(match.tournamentId);
  const pool = mapPools[tournament?.game ?? "cs2"];
  const total = match.scoreA + match.scoreB;
  const remaining = { a: match.scoreA, b: match.scoreB };
  const decidingSide = match.winner
    ? match.winner === match.teamA
      ? "a"
      : "b"
    : null;
  if (decidingSide) remaining[decidingSide]--;
  const results: MapResult[] = [];
  const offset = hashString(match.id) % pool.length;
  for (let index = 0; index < total; index++) {
    let winner: "a" | "b";
    if (decidingSide && index === total - 1) {
      winner = decidingSide;
    } else {
      const roll =
        hashString(`${match.id}:${index}`) % (remaining.a + remaining.b);
      winner = roll < remaining.a ? "a" : "b";
      remaining[winner]--;
    }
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
