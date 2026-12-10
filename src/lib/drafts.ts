import { validTeamIcon } from "../../shared/team-icon";

const teamKey = "cgp.draft.team";
const recruitKey = "cgp.draft.recruit";
const signupKey = "cgp.draft.signup";

export function draftDestination(value: unknown) {
  return value === "/teams" || value === "/recruitment" ? value : undefined;
}

export function rememberSignupDraft(email: string, destination?: string) {
  try {
    if (draftDestination(destination)) {
      sessionStorage.setItem(
        signupKey,
        JSON.stringify({ email: email.trim().toLowerCase(), destination }),
      );
    } else {
      sessionStorage.removeItem(signupKey);
    }
  } catch {
    return;
  }
}

export function takeSignupDraft(email: string) {
  try {
    const saved = JSON.parse(sessionStorage.getItem(signupKey) || "null");
    sessionStorage.removeItem(signupKey);
    if (saved?.email === email.toLowerCase())
      return draftDestination(saved.destination);
  } catch {
    return;
  }
}

function draftKey(key: string, accountId?: string | null) {
  return accountId ? `${key}.${accountId}` : key;
}

export function changeDraftAccount(
  previous: string | null,
  next: string | null,
  resumePath?: string,
) {
  if (previous === next) return;
  for (const [path, key] of [
    ["/teams", teamKey],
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

function saveDraft(key: string, draft: TeamDraft | RecruitDraft) {
  try {
    sessionStorage.setItem(key, JSON.stringify(draft));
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
