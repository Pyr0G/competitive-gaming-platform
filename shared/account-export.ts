import type { Game, GamingProfile, Language } from "./contracts";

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

export interface ExportMembership {
  name: string;
  tag: string;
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
