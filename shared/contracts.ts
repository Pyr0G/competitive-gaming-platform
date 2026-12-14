import type { RosterPosition, TeamInvitation } from "./roster";
import type {
  ModeratedTeam,
  TeamAlertRecord,
  TeamStatus as TeamModerationStatus,
} from "./moderation";

export type Language = "en" | "pl";

export const minSearchLength = 2;
export const maxSearchLength = 64;

export function normalizeSearchQuery(value: string): string {
  return value.normalize("NFKC").trim().toLowerCase();
}

export const gamingRoles = ["entry", "support", "awp", "igl", "flex"] as const;
export const availabilityTimes = [
  "daytime",
  "evenings",
  "nights",
  "weekends",
] as const;
export const spokenLanguages = [
  "en",
  "pl",
  "de",
  "fr",
  "es",
  "it",
  "pt",
  "nl",
  "sv",
  "da",
  "fi",
  "cs",
  "sk",
  "uk",
  "ru",
  "tr",
] as const;
export const maxSpokenLanguages = 5;

export type GamingRole = (typeof gamingRoles)[number];
export type AvailabilityTime = (typeof availabilityTimes)[number];
export type SpokenLanguage = (typeof spokenLanguages)[number];

export interface GamingProfile {
  role: GamingRole | null;
  availability: AvailabilityTime[];
  languages: SpokenLanguage[];
}

export interface FaceitProfile {
  nickname: string | null;
  level: number | null;
  checkedAt: string | null;
  status: "current" | "stale" | "unavailable";
}

export interface OwnFaceitProfile extends FaceitProfile {
  linkId: string;
}

export interface Player {
  id: string;
  username: string;
  bio: string;
  createdAt: string;
}

export interface Account extends Player {
  email: string;
  emailVerified: boolean;
  language: Language;
  locale: string;
  timeZone: string;
  isAdmin: boolean;
  gaming: GamingProfile;
  faceit: OwnFaceitProfile | null;
  faceitLinkAvailable: boolean;
}

export interface PlayerResponse {
  player: Player;
  gaming: GamingProfile;
  faceit: FaceitProfile | null;
  relationship: { blockedByMe: boolean; blockedByOther: boolean } | null;
}

export interface PlayerTeamsResponse {
  nextCursor: string | null;
  teams: {
    id: string;
    name: string;
    tag: string;
    game: Game | null;
    iconPixels: string | null;
    role: "captain" | "member";
    position: RosterPosition;
    hidden?: boolean;
    joinedAt: string;
  }[];
}

export interface AuthResponse {
  account: Account | null;
  csrfToken: string | null;
  localDev?: boolean;
}

export interface Message {
  deleted?: boolean;
  id: number;
  conversationId: string;
  senderId: string;
  body: string;
  createdAt: string;
  clientId: string;
}

export interface ConversationSummary {
  playerDeleted?: boolean;
  id: string;
  player: Player;
  unreadCount: number;
  lastMessage: Message | null;
  blockedByMe: boolean;
  blockedByOther: boolean;
  unavailable: boolean;
}

export interface SyncResponse {
  privacyRevision: number;
  teamAlerts?: TeamAlertRecord[];
  conversations: ConversationSummary[];
  messages: Message[];
  hasMore: boolean;
  unreadCount: number;
}

export interface UnreadConversationsResponse {
  conversations: {
    playerDeleted?: boolean;
    id: string;
    username: string;
    preview: string | null;
  }[];
  nextBefore: number | null;
}

export interface SearchResponse {
  players: Player[];
  teams: TeamSummary[];
  nextCursor: string | null;
  nextTeamCursor: string | null;
  categories: {
    type: "players" | "teams" | "tournaments";
    available: boolean;
  }[];
}

export interface AdminUser extends Player {
  isAdmin: boolean;
  banRevision: number;
  bannedAt: string | null;
  bannedUntil: string | null;
  banReason: string | null;
}

export interface ReportEvidence {
  id: number;
  senderId: string;
  username: string;
  body: string;
  createdAt: string;
}

export interface Report {
  id: string;
  reporterId: string;
  reporterUsername: string;
  reportedUserId: string;
  reportedUsername: string;
  reason: string;
  status: "open" | "resolved";
  evidence: ReportEvidence[];
  resolution: string | null;
  createdAt: string;
  resolvedAt: string | null;
}

export interface AdminAction {
  id: number;
  actorUsername: string;
  targetUsername: string | null;
  team: { id: string; name: string; tag: string; exists: boolean } | null;
  action:
    | "ban"
    | "unban"
    | "resolve_report"
    | "review_notice"
    | "approve_team"
    | "reject_team";
  reason: string | null;
  expiresAt: string | null;
  createdAt: string;
}

export const postTags = [
  "update",
  "tournament",
  "patch",
  "announcement",
] as const;
export type PostTag = (typeof postTags)[number];
export const postCovers = ["tactical", "hex", "arena", "radar"] as const;
export type PostCover = (typeof postCovers)[number];

export interface Post {
  id: string;
  title: string;
  body: string;
  tag: PostTag;
  cover: PostCover;
  bannerUrl: string | null;
  authorUsername: string;
  createdAt: string;
  updatedAt: string;
}

export interface AdminOverviewResponse {
  players: number;
  banned: number;
  openReports: number;
  pendingTeams: number;
  activeTeams: number;
  restrictedTeams: number;
  openAlerts: number;
  posts: number;
  integrations: {
    provider: "faceit" | "steam" | "riot";
    mode: "live" | "sandbox";
  }[];
}

export interface PostsResponse {
  posts: Post[];
}

export interface PostResponse {
  post: Post;
}

export interface AdminPostsResponse extends PostsResponse {
  nextCursor: string | null;
}

export type TeamStatus = "pending" | "approved" | "rejected";
export const teamGames = ["cs2", "valorant"] as const;
export type Game = (typeof teamGames)[number];

export interface TeamSummary {
  starterPlaces: number;
  substitutePlaces: number;
  recruiting: boolean;
  locked: boolean;
  id: string;
  name: string;
  tag: string;
  game: Game | null;
  status: TeamStatus;
  moderationStatus: TeamModerationStatus;
  iconPixels: string | null;
  captainId: string | null;
  captainUsername: string | null;
  memberCount: number;
  createdAt: string;
}

export interface TeamMember {
  position: RosterPosition;
  id: string;
  username: string;
  role: "captain" | "member";
  joinedAt: string;
}

export interface TeamHandoverOffer {
  id: string;
  teamId: string;
  teamName: string | null;
  game?: Game | null;
}

export interface TeamHandoverPage {
  offers: TeamHandoverOffer[];
  nextCursor: string | null;
}

export interface PendingTeamHandover {
  id: string;
  nomineeId: string;
}

export interface TeamDetails extends TeamSummary {
  captainOptions?: {
    settingsRevision: number;
    canChangeGame: boolean;
    canMoveToStarter: boolean;
    canMoveToSubstitute: boolean;
  };
  invitation?: TeamInvitation;
  recruitmentOpen: boolean;
  archivedAt?: string;
  adminModeration?: Pick<ModeratedTeam, "statusRevision" | "openAlerts">;
  suspendedUntil?: string | null;
  handoverOffer?: PendingTeamHandover;
  frozen: boolean;
  members: TeamMember[];
}

export interface TeamsResponse {
  teams: TeamSummary[];
  nextCursor: string | null;
}

export interface ApiError {
  error: { code: string };
}
