import { createContext, useContext } from "react";
import type {
  Account,
  AuthResponse,
  ConversationSummary,
  Message,
} from "../../shared/contracts";
import type { Request } from "../lib/api";
import type { TeamAlertRecord } from "../../shared/moderation";

export type AccountChanges = Pick<Account, "id"> &
  Partial<Omit<Account, "gaming">> & { gaming?: Partial<Account["gaming"]> };

type Session = {
  account: Account | null;
  loading: boolean;
  localDev: boolean;
  loginDestination: string | null;
  request: Request;
  authenticate: (result: AuthResponse, resumePath?: string) => void;
  updateAccount: (changes: AccountChanges) => void;
  captureSession: () => () => boolean;
  refreshSession: () => Promise<boolean>;
  logout: (onSignedOut?: () => void) => Promise<void>;
  requireLogin: (next?: string) => void;
};
export const SessionContext = createContext<Session>(null!);
export const useSession = () => useContext(SessionContext);
export type ReportTarget = { messageId: number; username: string };
type Chat = {
  teamAlerts: TeamAlertRecord[];
  conversations: ConversationSummary[];
  privacyRevision: number;
  selected: string | null;
  messages: Message[];
  hasMore: boolean;
  unread: number;
  loading: boolean;
  error: string;
  open: boolean;
  show: () => void;
  close: () => void;
  select: (id: string) => void;
  start: (playerId: string) => Promise<void>;
  send: (body: string, clientId: string) => Promise<void>;
  previous: () => Promise<void>;
  refresh: () => void;
  report: (target: ReportTarget) => void;
};
export const ChatContext = createContext<Chat>(null!);
export const useChat = () => useContext(ChatContext);
