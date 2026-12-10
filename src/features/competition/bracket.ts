import { hashString } from "../../components/art/hash";
import { findShowcaseTeam } from "../showcase/teams";
import type { ShowcaseTournament } from "../showcase/types";

export type MatchState = "finished" | "live" | "upcoming" | "pending";

export interface BracketSlot {
  teamId: string | null;
  score: number | null;
}

export interface BracketMatch {
  id: string;
  tournamentId: string;
  round: number;
  index: number;
  a: BracketSlot;
  b: BracketSlot;
  winner: string | null;
  state: MatchState;
  bye: boolean;
}

export interface Bracket {
  tournamentId: string;
  size: number;
  rounds: BracketMatch[][];
}

export interface Standing {
  teamId: string;
  played: number;
  won: number;
  lost: number;
  mapsFor: number;
  mapsAgainst: number;
  points: number;
}

export interface RoundRobin {
  tournamentId: string;
  matches: BracketMatch[];
  standings: Standing[];
}

type TournamentInput = Pick<
  ShowcaseTournament,
  "id" | "status" | "participants" | "format" | "bestOf" | "openingDraw"
>;

export function ratingOf(teamId: string) {
  return findShowcaseTeam(teamId)?.rating ?? 1500;
}

export function bracketSize(count: number) {
  let size = 2;
  while (size < count) size *= 2;
  return size;
}

export function seedOrder(size: number) {
  let order = [1];
  while (order.length < size) {
    const next = order.length * 2;
    order = order.flatMap((seed) => [seed, next + 1 - seed]);
  }
  return order;
}

export function seedTeams(teamIds: string[]) {
  return [...teamIds].sort(
    (a, b) => ratingOf(b) - ratingOf(a) || a.localeCompare(b),
  );
}

export function decide(a: string, b: string, salt: string, maps: number) {
  const chance = 1 / (1 + 10 ** ((ratingOf(b) - ratingOf(a)) / 400));
  const roll = (hashString(`${salt}:${a}:${b}`) % 1000) / 1000;
  const aWins = roll < chance;
  const wins = Math.floor(maps / 2) + 1;
  const loserScore = maps === 1 ? 0 : hashString(`${salt}:${b}:${a}`) % wins;
  return {
    winner: aWins ? a : b,
    scoreA: aWins ? wins : loserScore,
    scoreB: aWins ? loserScore : wins,
  };
}

export function matchId(tournamentId: string, round: number, index: number) {
  return `${tournamentId}~r${round + 1}~m${index + 1}`;
}

function emptyMatch(
  tournamentId: string,
  round: number,
  index: number,
): BracketMatch {
  return {
    id: matchId(tournamentId, round, index),
    tournamentId,
    round,
    index,
    a: { teamId: null, score: null },
    b: { teamId: null, score: null },
    winner: null,
    state: "pending",
    bye: false,
  };
}

export function buildBracket(tournament: TournamentInput): Bracket {
  const size = bracketSize(tournament.participants.length);
  const seeded = seedTeams(tournament.participants);
  const draw = tournament.openingDraw
    ? tournament.participants
    : seedOrder(size).map((seed) => seeded[seed - 1]);
  const total = Math.log2(size);
  const maps = tournament.bestOf;
  const rounds: BracketMatch[][] = [];
  for (let round = 0; round < total; round++) {
    rounds.push(
      Array.from({ length: size / 2 ** (round + 1) }, (_, index) =>
        emptyMatch(tournament.id, round, index),
      ),
    );
  }
  rounds[0].forEach((match, index) => {
    match.a.teamId = draw[index * 2] ?? null;
    match.b.teamId = draw[index * 2 + 1] ?? null;
  });
  const played = tournament.status === "live" ? Math.max(0, total - 2) : 0;
  rounds.forEach((matches, round) => {
    matches.forEach((match) => {
      const { a, b } = match;
      if (round === 0 && (a.teamId === null) !== (b.teamId === null)) {
        match.winner = a.teamId ?? b.teamId;
        match.state = "finished";
        match.bye = true;
      } else if (a.teamId && b.teamId) {
        if (round < played) {
          const result = decide(a.teamId, b.teamId, match.id, maps);
          a.score = result.scoreA;
          b.score = result.scoreB;
          match.winner = result.winner;
          match.state = "finished";
        } else if (
          tournament.status === "live" &&
          round === played &&
          match.index === 0
        ) {
          const result = decide(a.teamId, b.teamId, match.id, maps);
          const lead = Math.max(result.scoreA, result.scoreB) - 1;
          const trail = hashString(match.id) % (lead + 1);
          const aLeads = result.winner === a.teamId;
          a.score = maps === 1 ? 0 : aLeads ? lead : trail;
          b.score = maps === 1 ? 0 : aLeads ? trail : lead;
          match.state = "live";
        } else {
          match.state = "upcoming";
        }
      }
      if (match.winner && rounds[round + 1]) {
        const next = rounds[round + 1][Math.floor(match.index / 2)];
        const slot = match.index % 2 === 0 ? next.a : next.b;
        slot.teamId = match.winner;
      }
    });
  });
  return { tournamentId: tournament.id, size, rounds };
}

export function buildRoundRobin(tournament: TournamentInput): RoundRobin {
  const seeded = seedTeams(tournament.participants);
  const rotation: (string | null)[] = [...seeded];
  if (rotation.length % 2 !== 0) rotation.push(null);
  const pairs: {
    teamA: string;
    teamB: string;
    round: number;
    index: number;
  }[] = [];
  for (let round = 0; round < rotation.length - 1; round++) {
    let index = 0;
    for (let slot = 0; slot < rotation.length / 2; slot++) {
      const teamA = rotation[slot];
      const teamB = rotation[rotation.length - 1 - slot];
      if (teamA === null || teamB === null) continue;
      pairs.push({ teamA, teamB, round, index: index++ });
    }
    rotation.splice(1, 0, rotation.pop()!);
  }
  const finished =
    tournament.status === "live" ? Math.max(0, pairs.length - 2) : 0;
  const matches = pairs.map(({ teamA, teamB, round, index }, position) => {
    const match = emptyMatch(tournament.id, round, index);
    match.a.teamId = teamA;
    match.b.teamId = teamB;
    if (position < finished) {
      const result = decide(teamA, teamB, match.id, tournament.bestOf);
      match.a.score = result.scoreA;
      match.b.score = result.scoreB;
      match.winner = result.winner;
      match.state = "finished";
    } else if (tournament.status === "live" && position === finished) {
      match.a.score = 0;
      match.b.score = 0;
      match.state = "live";
    } else {
      match.state = "upcoming";
    }
    return match;
  });
  const table = new Map<string, Standing>(
    seeded.map((teamId) => [
      teamId,
      {
        teamId,
        played: 0,
        won: 0,
        lost: 0,
        mapsFor: 0,
        mapsAgainst: 0,
        points: 0,
      },
    ]),
  );
  for (const match of matches) {
    if (match.state !== "finished") continue;
    const home = table.get(match.a.teamId!)!;
    const away = table.get(match.b.teamId!)!;
    home.played++;
    away.played++;
    home.mapsFor += match.a.score ?? 0;
    home.mapsAgainst += match.b.score ?? 0;
    away.mapsFor += match.b.score ?? 0;
    away.mapsAgainst += match.a.score ?? 0;
    const winner = match.winner === home.teamId ? home : away;
    const loser = winner === home ? away : home;
    winner.won++;
    winner.points += 3;
    loser.lost++;
  }
  const standings = [...table.values()].sort(
    (x, y) =>
      y.points - x.points ||
      y.mapsFor - y.mapsAgainst - (x.mapsFor - x.mapsAgainst) ||
      ratingOf(y.teamId) - ratingOf(x.teamId),
  );
  return { tournamentId: tournament.id, matches, standings };
}

export function tournamentSchedule(tournament: TournamentInput) {
  if (tournament.format === "roundRobin") {
    const robin = buildRoundRobin(tournament);
    return { robin, bracket: null, matches: robin.matches };
  }
  const bracket = buildBracket(tournament);
  return { robin: null, bracket, matches: bracket.rounds.flat() };
}

export function roundLabelKey(round: number, total: number) {
  const fromEnd = total - round;
  if (fromEnd === 1) return "final" as const;
  if (fromEnd === 2) return "semi" as const;
  if (fromEnd === 3) return "quarter" as const;
  return "round" as const;
}
