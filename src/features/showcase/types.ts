import type { RankTier } from "../../components/art/RankBadge";
import type { Game } from "../../../shared/contracts";

export type Copy = { en: string; pl: string };

export type { Game };

export type ShowcasePlayer = {
  handle: string;
  role: string;
  tier: RankTier;
  captain: boolean;
};

export type ShowcaseTeam = {
  id: string;
  name: string;
  tag: string;
  game: Game;
  country: string;
  rating: number;
  won: number;
  lost: number;
  roundBalance: number;
  form: ("W" | "L")[];
  roster: ShowcasePlayer[];
  founded: string;
  recruiting: boolean;
};

export type ShowcaseMatchStatus = "live" | "finished" | "upcoming";

export type ShowcaseMatch = {
  id: string;
  tournamentId: string;
  teamA: string;
  teamB: string;
  scoreA: number | null;
  scoreB: number | null;
  status: ShowcaseMatchStatus;
  bestOf: number;
  startsAt: string;
};

export type ShowcaseTournament = {
  id: string;
  name: string;
  game: Game;
  status: "live" | "open" | "upcoming";
  slots: number;
  prizePool: number;
  startsAt: string;
  format: "singleElimination" | "roundRobin";
  bestOf: 1 | 3;
  openingDraw?: boolean;
  tone: "red" | "cyan" | "violet" | "gold" | "green";
  backdrop: "tactical" | "hex" | "arena" | "radar";
  participants: string[];
};

export type NewsTheme =
  "tournament" | "patch" | "transfer" | "community" | "interview" | "guide";

export type ShowcaseNews = {
  id: string;
  theme: NewsTheme;
  title: Copy;
  excerpt: Copy;
  publishedAt: string;
  readMinutes: number;
  stats: { label: Copy; value: string }[];
  teams: string[];
};

export type ShowcaseListing = {
  id: string;
  kind: "team" | "player";
  game: Game;
  role: string;
  tier: RankTier;
  elo: number;
  author: string;
  teamId: string | null;
  title: Copy;
  text: Copy;
  tags: string[];
  availability: Copy;
  postedHoursAgo: number;
};
