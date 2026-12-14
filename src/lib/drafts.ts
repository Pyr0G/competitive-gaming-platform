import { validTeamIcon } from "../../shared/team-icon";
import type { Account } from "../../shared/contracts";

const teamKey = "cgp.draft.team";
const invitationKey = "cgp.draft.invitation";
const recruitKey = "cgp.draft.recruit";
const emailDraftKey = "cgp.draft.email";
type EmailFlow = "activation" | "recovery";

export function draftDestination(value: unknown) {
  return value === "/teams" || value === "/recruitment" ? value : undefined;
}

export function rememberEmailDraft(
  flow: EmailFlow,
  email: string,
  destination?: string,
) {
  try {
    const path = draftDestination(destination);
    if (
      path &&
      (sessionStorage.getItem(path === "/teams" ? teamKey : recruitKey) !==
        null ||
        (path === "/teams" && sessionStorage.getItem(invitationKey) !== null))
    ) {
      sessionStorage.setItem(
        emailDraftKey,
        JSON.stringify({
          flow,
          email: email.trim().toLowerCase(),
          destination: path,
        }),
      );
    } else {
      sessionStorage.removeItem(emailDraftKey);
    }
  } catch {
    return;
  }
}

export function takeEmailDraft(
  account: Pick<Account, "email" | "emailVerified">,
  flow?: EmailFlow | "login",
  fallback?: string,
) {
  try {
    const stored = sessionStorage.getItem(emailDraftKey);
    if (stored === null) return draftDestination(fallback);
    sessionStorage.removeItem(emailDraftKey);
    const saved = JSON.parse(stored);
    if (
      account.emailVerified &&
      saved?.email === account.email.toLowerCase() &&
      (flow === "login" ? Boolean(fallback) : !flow || saved.flow === flow) &&
      (!fallback || saved.destination === fallback)
    )
      return draftDestination(saved.destination);
  } catch {
    return draftDestination(fallback);
  }
}

export function emailDraftRetry(flow: EmailFlow) {
  try {
    const saved = JSON.parse(sessionStorage.getItem(emailDraftKey) || "null");
    if (saved?.flow === flow) return draftDestination(saved.destination);
  } catch {
    return;
  }
}

function draftKey(key: string, accountId?: string | null) {
  return accountId ? `${key}.${accountId}` : key;
}

export function discardOtherAccountDrafts(accountId: string | null) {
  try {
    for (const key of Object.keys(sessionStorage)) {
      if (
        (key.startsWith(teamKey + ".") ||
          key.startsWith(recruitKey + ".") ||
          key.startsWith(invitationKey + ".")) &&
        key !== draftKey(teamKey, accountId) &&
        key !== draftKey(invitationKey, accountId) &&
        key !== draftKey(recruitKey, accountId)
      )
        sessionStorage.removeItem(key);
    }
  } catch {
    return;
  }
}

export function changeDraftAccount(
  previous: string | null,
  next: string | null,
  resumePath?: string,
) {
  if (previous === next) return;
  for (const [path, key] of [
    ["/teams", teamKey],
    ["/teams", invitationKey],
    ["/recruitment", recruitKey],
  ] as const) {
    try {
      const source = draftKey(key, previous);
      const draft = sessionStorage.getItem(source);
      if (draft === null) continue;
      sessionStorage.removeItem(source);
      if (resumePath === path && previous === null && next)
        sessionStorage.setItem(draftKey(key, next), draft);
    } catch {
      continue;
    }
  }
}

export type TeamDraft = {
  name: string;
  tag: string;
  game?: "cs2" | "valorant";
  iconUrl: string;
  iconPixels?: string | null;
};
export type RecruitDraft = {
  type: string;
  title?: string;
  game?: "cs2" | "valorant";
  role: string;
  level: string;
  description: string;
};

function saveDraft(key: string, draft: TeamDraft | RecruitDraft | string) {
  try {
    sessionStorage.removeItem(emailDraftKey);
    sessionStorage.setItem(key, JSON.stringify(draft));
    if (key !== invitationKey) sessionStorage.removeItem(invitationKey);
    if (key === invitationKey) sessionStorage.removeItem(teamKey);
    return true;
  } catch {
    return false;
  }
}

function clearDraft(key: string, accountId?: string) {
  try {
    sessionStorage.removeItem(draftKey(key, accountId));
  } catch {
    return;
  }
}

export function saveTeamDraft(draft: TeamDraft) {
  return saveDraft(teamKey, draft);
}

export function readTeamDraft(accountId?: string): TeamDraft | null {
  try {
    const raw = sessionStorage.getItem(draftKey(teamKey, accountId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as TeamDraft;
    if (
      typeof parsed?.name === "string" &&
      typeof parsed?.tag === "string" &&
      (parsed.game === undefined ||
        parsed.game === "cs2" ||
        parsed.game === "valorant") &&
      typeof parsed?.iconUrl === "string" &&
      (parsed.iconPixels == null ||
        (typeof parsed.iconPixels === "string" &&
          validTeamIcon(parsed.iconPixels)))
    )
      return parsed;
  } catch {
    return null;
  }
  return null;
}

export function clearTeamDraft(accountId?: string) {
  clearDraft(teamKey, accountId);
}

export function saveInvitation(code: string) {
  return saveDraft(invitationKey, code);
}

export function readInvitation(accountId?: string): string | null {
  if (!accountId) return null;
  try {
    const raw = sessionStorage.getItem(draftKey(invitationKey, accountId));
    const code = raw && JSON.parse(raw);
    return typeof code === "string" && code.length <= 64 ? code : null;
  } catch {
    return null;
  }
}

export function clearInvitation(accountId?: string) {
  clearDraft(invitationKey, accountId);
}

export function saveRecruitDraft(draft: RecruitDraft) {
  return saveDraft(recruitKey, draft);
}

export function readRecruitDraft(accountId?: string): RecruitDraft | null {
  try {
    const raw = sessionStorage.getItem(draftKey(recruitKey, accountId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as RecruitDraft;
    if (
      typeof parsed?.type === "string" &&
      (parsed.title === undefined ||
        (typeof parsed.title === "string" && parsed.title.length <= 80)) &&
      (parsed.game === undefined ||
        parsed.game === "cs2" ||
        parsed.game === "valorant") &&
      typeof parsed?.role === "string" &&
      typeof parsed?.level === "string" &&
      typeof parsed?.description === "string"
    )
      return parsed;
  } catch {
    return null;
  }
  return null;
}

export function clearRecruitDraft(accountId?: string) {
  clearDraft(recruitKey, accountId);
}
