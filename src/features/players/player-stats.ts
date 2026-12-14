import { hashString } from "../../components/art/hash";
import { showcaseTeams } from "../showcase/teams";

export type PlayerMatch = {
  id: string;
  opponent: string;
  opponentTag: string;
  scoreFor: number;
  scoreAgainst: number;
  won: boolean;
  map: string;
  playedAt: string;
};

const maps = ["Mirage", "Inferno", "Nuke", "Ancient", "Anubis", "Dust II"];

export function samplePlayerStats(playerId: string) {
  const seed = hashString(playerId);
  const now = Date.now();
  const history: PlayerMatch[] = Array.from({ length: 6 }, (_, index) => {
    const roll = hashString(`${playerId}:${index}`);
    const opponent = showcaseTeams[roll % showcaseTeams.length];
    const won = roll % 5 < 3;
    const loser = 4 + (roll % 9);
    return {
      id: `${playerId}-${index}`,
      opponent: opponent.name,
      opponentTag: opponent.tag,
      scoreFor: won ? 13 : loser,
      scoreAgainst: won ? loser : 13,
      won,
      map: maps[(roll >>> 4) % maps.length],
      playedAt: new Date(
        now - (index * 2 + (roll % 2)) * 86400000,
      ).toISOString(),
    };
  });
  const wins = 18 + (seed % 40);
  const losses = 10 + ((seed >>> 8) % 30);
  return { wins, losses, history };
}

export function winRatio(wins: number, losses: number) {
  const total = wins + losses;
  return total ? Math.round((wins / total) * 100) : 0;
}
