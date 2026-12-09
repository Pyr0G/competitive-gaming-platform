import { validTeamIcon } from "../../shared/team-icon";

const teamKey = "cgp.draft.team";
const recruitKey = "cgp.draft.recruit";

export type TeamDraft = {
  name: string;
  tag: string;
  iconUrl: string;
  iconPixels?: string | null;
};
export type RecruitDraft = {
  type: string;
  role: string;
  level: string;
  description: string;
};

export function saveTeamDraft(draft: TeamDraft) {
  sessionStorage.setItem(teamKey, JSON.stringify(draft));
}

export function readTeamDraft(): TeamDraft | null {
  try {
    const raw = sessionStorage.getItem(teamKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as TeamDraft;
    if (
      typeof parsed?.name === "string" &&
      typeof parsed?.tag === "string" &&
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

export function clearTeamDraft() {
  sessionStorage.removeItem(teamKey);
}

export function saveRecruitDraft(draft: RecruitDraft) {
  sessionStorage.setItem(recruitKey, JSON.stringify(draft));
}

export function readRecruitDraft(): RecruitDraft | null {
  try {
    const raw = sessionStorage.getItem(recruitKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as RecruitDraft;
    if (
      typeof parsed?.type === "string" &&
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

export function clearRecruitDraft() {
  sessionStorage.removeItem(recruitKey);
}
