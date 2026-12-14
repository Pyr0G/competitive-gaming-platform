import { useSession } from "../../app/contexts";
import { useDemoMode } from "../../lib/demo-mode";
import { createLocalStore } from "../../lib/local-store";
import { findShowcaseTeam, showcaseTeams } from "../showcase/teams";
import { showcaseTournaments } from "../showcase/tournaments";
import { showcaseNews } from "../showcase/news";
import { showcaseMatches } from "../competition/matches";

export type PreviewRole = "guest" | "captain" | "admin";

export const previewCaptainTeam = "nova-strike";

export type ModerationStatus = "active" | "review" | "suspended";

export type TeamAlert = {
  id: string;
  template: string;
  message: string;
  deadlineHours: number;
  sentAt: string;
  acknowledged: boolean;
};

export type TeamModeration = {
  status: ModerationStatus;
  deleted: boolean;
  name?: string;
  tag?: string;
  alerts: TeamAlert[];
};

const emptyModeration: TeamModeration = {
  status: "active",
  deleted: false,
  alerts: [],
};

export const previewRoleStore = createLocalStore<PreviewRole>(
  "cgp.preview.role",
  "guest",
);

export const moderationStore = createLocalStore<Record<string, TeamModeration>>(
  "cgp.preview.moderation",
  {},
);

export function useViewerRole(): PreviewRole {
  const { account } = useSession();
  const preview = previewRoleStore.use();
  if (account?.isAdmin) return "admin";
  return import.meta.env.DEV ? preview : "guest";
}

export function useModerationMap() {
  return moderationStore.use();
}

export function useShowcaseTeamLookup() {
  const moderation = useModerationMap();
  const demo = useDemoMode();
  return (id: string | null) => {
    const team = demo && id ? findShowcaseTeam(id) : undefined;
    if (!team) return undefined;
    const edit = moderation[team.id];
    if (edit?.deleted) return undefined;
    if (!edit) return team;
    return { ...team, name: edit.name ?? team.name, tag: edit.tag ?? team.tag };
  };
}

export function useVisibleShowcaseTeams(ids?: string[]) {
  const getTeam = useShowcaseTeamLookup();
  return (ids ?? showcaseTeams.map((team) => team.id))
    .map(getTeam)
    .filter((team) => team !== undefined);
}

export function useShowcaseMatchVisibility() {
  const moderation = useModerationMap();
  return (teamA: string | null, teamB: string | null) =>
    !(teamA && moderation[teamA]?.deleted) &&
    !(teamB && moderation[teamB]?.deleted);
}

export function useVisibleShowcaseMatches() {
  const isVisible = useShowcaseMatchVisibility();
  const demo = useDemoMode();
  if (!demo) return [];
  return showcaseMatches.filter((match) => isVisible(match.teamA, match.teamB));
}

export function useShowcaseTournaments() {
  return useDemoMode() ? showcaseTournaments : [];
}

export function useShowcaseNews() {
  return useDemoMode() ? showcaseNews : [];
}

export function useModeration(teamId: string): TeamModeration {
  return useModerationMap()[teamId] ?? emptyModeration;
}

export function patchModeration(
  teamId: string,
  change: (current: TeamModeration) => TeamModeration,
) {
  moderationStore.update((map) => ({
    ...map,
    [teamId]: change(map[teamId] ?? emptyModeration),
  }));
}

export function sendAlert(
  teamId: string,
  alert: Pick<TeamAlert, "template" | "message" | "deadlineHours">,
) {
  patchModeration(teamId, (current) => ({
    ...current,
    alerts: [
      {
        ...alert,
        id: crypto.randomUUID(),
        sentAt: new Date().toISOString(),
        acknowledged: false,
      },
      ...current.alerts,
    ],
  }));
}

export function acknowledgeAlert(teamId: string, alertId: string) {
  patchModeration(teamId, (current) => ({
    ...current,
    alerts: current.alerts.map((alert) =>
      alert.id === alertId ? { ...alert, acknowledged: true } : alert,
    ),
  }));
}

export function resetPreview() {
  moderationStore.clear();
  previewRoleStore.set("guest");
}

export function useIsTeamCaptain(teamId: string, captainId?: string | null) {
  const { account } = useSession();
  const role = useViewerRole();
  if (account && captainId && account.id === captainId) return true;
  return role === "captain" && teamId === previewCaptainTeam;
}
