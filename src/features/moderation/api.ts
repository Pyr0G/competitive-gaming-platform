import { json, type Request } from "../../lib/api";
import type {
  AlertTemplate,
  TeamActionTarget,
  TeamStatus,
} from "../../../shared/moderation";

export function teamListPath(query: string, status: TeamStatus | "all") {
  const params = new URLSearchParams();
  if (query) params.set("q", query);
  if (status !== "all") params.set("status", status);
  return params.size ? `/admin/teams?${params}` : "/admin/teams";
}

export function changeTeamStatus(
  request: Request,
  team: TeamActionTarget,
  status: TeamStatus,
  reason: string,
  durationHours?: number,
) {
  return request<unknown>(
    `/admin/teams/${team.id}/status`,
    json("POST", {
      status,
      expectedStatus: team.status,
      expectedRevision: team.statusRevision,
      reason,
      durationHours,
    }),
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

export function acknowledgeAlert(request: Request, alertId: string) {
  return request<unknown>(
    `/team-alerts/${alertId}/acknowledge`,
    json("POST", {}),
  );
}
