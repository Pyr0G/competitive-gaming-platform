import type { Game, GamingProfile, Language, TeamMember } from "./contracts";
import type { OwnGameAccount, PublicGameAccount } from "./game-accounts";

export const accountExportGrantSeconds = 3600;

export interface ExportAccount {
  id: string;
  username: string;
  email: string;
  emailVerifiedAt: string | null;
  bio: string;
  createdAt: string;
  language: Language;
  locale: string;
  timeZone: string;
  gaming: GamingProfile;
}

export interface ExportLink {
  playerId: string;
  nickname: string | null;
  level: number | null;
  linkedAt: string;
  unlinkedAt: string | null;
}

export type ExportGameAccount = PublicGameAccount &
  Pick<
    OwnGameAccount,
    "lookup" | "region" | "externalId" | "verifiedAt" | "linkedAt"
  >;

export interface ExportMembership {
  position: TeamMember["position"];
  name: string | null;
  tag: string | null;
  game: Game | null;
  role: "captain" | "member";
  joinedAt: string;
}

export interface ExportMessage {
  conversation: string;
  body: string;
  createdAt: string;
}

export interface ExportPage {
  version: 1;
  account: ExportAccount;
  gameAccounts?: ExportGameAccount[];
  faceitLinks: ExportLink[];
  teamMemberships: ExportMembership[];
  messages: ExportMessage[];
  continuation?: {
    token: string;
    linksAfter: number;
    membershipsAfter: number;
    messagesAfter: number;
  };
}
