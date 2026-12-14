export const rosterPositions = ["starter", "substitute"] as const;
export type RosterPosition = (typeof rosterPositions)[number];
export const starterLimit = 5;
export const substituteLimit = 2;

export interface TeamInvitation {
  id: string;
  expiresAt: string;
}

export interface IssuedInvitation extends TeamInvitation {
  code: string;
}
