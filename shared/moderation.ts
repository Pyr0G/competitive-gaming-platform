export const teamStatuses = ["active", "review", "suspended"] as const;
export type TeamStatus = (typeof teamStatuses)[number];

export const alertTemplates = [
  "rename",
  "logo",
  "roster",
  "conduct",
  "custom",
] as const;
export type AlertTemplate = (typeof alertTemplates)[number];

export const alertDeadlineHours = [24, 48, 72, 168] as const;
export const sanctionHours = [1, 24, 168, 720] as const;

export const moderationActions = [
  "edit",
  "review",
  "suspend",
  "restore",
  "alert",
  "delete",
  "handover",
] as const;
export type ModerationActionName = (typeof moderationActions)[number];

export interface TeamActionTarget {
  id: string;
  name: string;
  tag: string;
  captainId: string | null;
  status: TeamStatus;
  statusRevision: number;
  suspendedUntil: string | null;
  openAlerts: number;
}

export interface ModeratedTeam extends TeamActionTarget {
  captainUsername: string | null;
  memberCount: number;
  createdAt: string;
  statusReason: string | null;
}

export interface TeamAlertRecord {
  id: string;
  teamId: string;
  teamName: string;
  template: AlertTemplate;
  message: string;
  deadlineAt: string;
  acknowledgedAt: string | null;
  createdAt: string;
  senderUsername: string;
}

export interface ModerationLogEntry {
  id: number;
  actorUsername: string;
  teamId: string | null;
  teamExists: boolean;
  teamName: string;
  action: ModerationActionName;
  handover?: {
    nomineeUsername: string;
    decidedByUsername: string | null;
    decidedAt: string | null;
    outcome: "pending" | "accepted" | "declined" | "cancelled";
  };
  reason: string;
  expiresAt: string | null;
  createdAt: string;
}

export interface BannedUser {
  id: string;
  username: string;
  bannedAt: string;
  bannedUntil: string | null;
  banReason: string | null;
}

export interface ModeratedTeamsResponse {
  teams: ModeratedTeam[];
  nextCursor: string | null;
}

export interface TeamAlertsResponse {
  alerts: TeamAlertRecord[];
}

export interface TeamAlertHistoryResponse extends TeamAlertsResponse {
  nextCursor: string | null;
}

export interface ModerationLogResponse {
  entries: ModerationLogEntry[];
  nextCursor: string | null;
}

export interface BannedUsersResponse {
  users: BannedUser[];
  nextCursor: string | null;
}

export interface TeamStatusResponse {
  status: TeamStatus;
}
