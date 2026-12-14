import type { Game, TeamMember } from "./contracts";

export interface LineupTeam {
  id: string;
  name: string;
  tag: string;
}

export type LineupPlayer = Pick<
  TeamMember,
  "id" | "username" | "position" | "role"
>;

export interface LineupHistory {
  id: string;
  eventId: string;
  status: "active" | "completed";
  name: string;
  game: Game;
  createdAt: string;
  bestOf: 1 | 3 | 5 | null;
  team: LineupTeam;
  opponent: LineupTeam | null;
  lineup: LineupPlayer[];
  result: {
    score: number;
    opponentScore: number;
    confirmedAt: string;
  } | null;
}

export interface LineupHistoryPage {
  events: LineupHistory[];
  nextCursor: string | null;
}
