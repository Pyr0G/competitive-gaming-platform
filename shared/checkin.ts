export const checkInMinutes = 30;

export const tournamentIdPattern = /^[a-z0-9][a-z0-9-]{1,47}$/;
export const matchIdPattern = /^[a-z0-9][a-z0-9~-]{1,79}$/;
export const faceitMatchIdPattern = /^[A-Za-z0-9-]{6,64}$/;

export type RegistrationStatus =
  | "registered"
  | "checked_in"
  | "waitlist"
  | "disqualified_noshow"
  | "disqualified_ineligible";

export type CheckInPhase = "scheduled" | "open" | "closed";

export interface CheckInTeam {
  id: string;
  name: string;
  tag: string;
  iconPixels: string | null;
}

export interface CheckInWindow {
  game: "cs2" | "valorant";
  format: "single_elimination" | "round_robin";
  eventStatus: "active" | "completed" | "cancelled";
  slots: number;
  opensAt: string;
  closesAt: string;
  finalizedAt: string | null;
  phase: CheckInPhase;
}

export interface Registration {
  team: CheckInTeam;
  own: boolean;
  status: RegistrationStatus;
  waitlistPosition: number | null;
  registeredAt: string;
  checkedInAt: string | null;
}

export interface CheckInResponse {
  matchIds: string[];
  window: CheckInWindow | null;
  registrations: Registration[];
  captainTeams: CheckInTeam[];
  serverTime: string;
}

export type LobbyStatus = "open" | "disputed" | "verified";
export type LobbySide = "a" | "b";

export interface LobbyReport {
  side: LobbySide;
  scoreA: number;
  scoreB: number;
  proofUrl: string | null;
  reportedAt: string;
}

export interface LobbyDispute {
  id: string;
  side: LobbySide | null;
  reason: string;
  proofUrl: string | null;
  status: "open" | "resolved";
  resolutionScoreA: number | null;
  resolutionScoreB: number | null;
  resolutionNote: string | null;
  createdAt: string;
  resolvedAt: string | null;
}

export interface FaceitResult {
  matchId: string;
  scoreA: number | null;
  scoreB: number | null;
  state: "finished" | "ongoing" | "scheduled" | null;
  source: "live" | "sandbox" | null;
  syncedAt: string | null;
}

export interface MatchLobby {
  matchId: string;
  tournamentId: string;
  teamA: CheckInTeam | null;
  teamB: CheckInTeam | null;
  bestOf: 1 | 3 | 5;
  status: LobbyStatus;
  scoreA: number | null;
  scoreB: number | null;
  winner: LobbySide | null;
  verifiedAt: string | null;
  faceit: FaceitResult | null;
  nextMatchId: string | null;
  reports: LobbyReport[];
  dispute: LobbyDispute | null;
}

export interface LobbyResponse {
  game: CheckInWindow["game"] | null;
  format: CheckInWindow["format"] | null;
  slots: number | null;
  eventStatus: CheckInWindow["eventStatus"] | null;
  lobby: MatchLobby | null;
  viewerSide: LobbySide | null;
  eligibleTeams: CheckInTeam[];
}

export interface AdminDispute extends LobbyDispute {
  lobby: MatchLobby;
}

export interface AdminDisputesResponse {
  nextCursor: string | null;
  disputes: AdminDispute[];
}

export function winsNeeded(bestOf: number) {
  return Math.ceil(bestOf / 2);
}

export function validSeriesScore(
  bestOf: number,
  scoreA: number,
  scoreB: number,
) {
  const needed = winsNeeded(bestOf);
  return (
    Number.isInteger(scoreA) &&
    Number.isInteger(scoreB) &&
    scoreA >= 0 &&
    scoreB >= 0 &&
    Math.max(scoreA, scoreB) === needed &&
    Math.min(scoreA, scoreB) < needed
  );
}

export function roundSize(slots: number, round: number) {
  const rounds = Math.ceil(Math.log2(slots));
  return Number.isInteger(round) && round > 0 && round <= rounds
    ? 2 ** (rounds - round)
    : 0;
}
