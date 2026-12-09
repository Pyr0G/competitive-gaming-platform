import { json, type Request } from "../../lib/api";
import type {
  AlertTemplate,
  BannedUsersResponse,
  ModeratedTeamsResponse,
  ModerationLogResponse,
  TeamAlertsResponse,
  TeamStatus,
} from "../../../shared/moderation";

function withCursor(
  path: string,
  params: URLSearchParams,
  cursor: string | null,
) {
  if (cursor) params.set("cursor", cursor);
  const query = params.toString();
  return query ? `${path}?${query}` : path;
}

export function fetchTeams(
  request: Request,
  query: string,
  status: TeamStatus | "all",
  cursor: string | null,
) {
  const params = new URLSearchParams();
  if (query) params.set("q", query);
  if (status !== "all") params.set("status", status);
  return request<ModeratedTeamsResponse>(
    withCursor("/admin/teams", params, cursor),
  );
}

export function changeTeamStatus(
  request: Request,
  teamId: string,
  status: TeamStatus,
  reason: string,
) {
  return request<unknown>(
    `/admin/teams/${teamId}/status`,
    json("POST", { status, reason }),
  );
}

export function editTeam(
  request: Request,
  teamId: string,
  change: { name?: string; tag?: string },
  reason: string,
) {
  return request<unknown>(
    `/admin/teams/${teamId}`,
    json("PATCH", { ...change, reason }),
  );
}

export function deleteTeam(request: Request, teamId: string, reason: string) {
  return request<unknown>(
    `/admin/teams/${teamId}/delete`,
    json("POST", { reason }),
  );
}

export function sendTeamAlert(
  request: Request,
  teamId: string,
  alert: { template: AlertTemplate; message: string; deadlineHours: number },
) {
  return request<unknown>(`/admin/teams/${teamId}/alerts`, json("POST", alert));
}

export function fetchTeamAlerts(request: Request, teamId: string) {
  return request<TeamAlertsResponse>(`/admin/teams/${teamId}/alerts`);
}

export function fetchLog(request: Request, cursor: string | null) {
  return request<ModerationLogResponse>(
    withCursor("/admin/moderation/log", new URLSearchParams(), cursor),
  );
}

export function fetchBans(request: Request, cursor: string | null) {
  return request<BannedUsersResponse>(
    withCursor("/admin/bans", new URLSearchParams(), cursor),
  );
}

export function fetchMyAlerts(request: Request) {
  return request<TeamAlertsResponse>("/me/team-alerts");
}

export function acknowledgeAlert(request: Request, alertId: string) {
  return request<unknown>(
    `/team-alerts/${alertId}/acknowledge`,
    json("POST", {}),
  );
}
