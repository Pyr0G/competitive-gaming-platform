import { expect } from "vitest";
import {
  createExecutionContext,
  waitOnExecutionContext,
} from "cloudflare:test";
import { env } from "cloudflare:workers";
import app from "../worker/index";
import type { TeamSummary } from "../shared/contracts";
import {
  type CheckInResponse,
  type LobbyResponse,
  type MatchLobby,
} from "../shared/checkin";
import { origin, register, type Client } from "./client";

export const tournament = "night-cup";
export const match = "night-cup~r1~m1";
export const nextMatch = "night-cup~r2~m1";

export async function call(
  path: string,
  client?: Client,
  method = "GET",
  body?: unknown,
  extra: Record<string, string> = {},
) {
  const headers = new Headers({ Origin: origin });
  if (client) {
    headers.set("Cookie", client.cookie);
    headers.set("X-CSRF-Token", client.csrf);
  }
  if (body !== undefined) headers.set("Content-Type", "application/json");
  const ctx = createExecutionContext();
  const response = await app.fetch(
    new Request(`${origin}/api${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
    { ...env, ...extra },
    ctx,
  );
  await waitOnExecutionContext(ctx);
  return response;
}

export async function admin(username: string) {
  const client = await register(username);
  await env.DB.prepare("UPDATE users SET is_admin = 1 WHERE id = ?")
    .bind(client.account.id)
    .run();
  return client;
}

export async function captain(
  staff: Client,
  username: string,
  tag: string,
  teamGame: "cs2" | "valorant" = "cs2",
) {
  const client = await register(username);
  const created = await call("/teams", client, "POST", {
    name: `${username} Squad`,
    tag,
    game: teamGame,
  });
  const team = ((await created.json()) as { team: TeamSummary }).team;
  const { id, name, game, iconPixels, captainId } = team;
  const approved = await call(`/admin/teams/${id}/approve`, staff, "POST", {
    name,
    tag: team.tag,
    game,
    iconPixels,
    captainId,
  });
  expect(approved.status).toBe(200);
  await env.DB.batch(
    Array.from({ length: 4 }, (_, i) => {
      const member = crypto.randomUUID();
      const label = tag + "Starter" + i;
      return [
        env.DB.prepare(
          "INSERT INTO users (id, username, username_key, email, email_key, password_hash) VALUES (?1,?2,lower(?2),?3,lower(?3),'synthetic')",
        ).bind(member, label, label + "@example.com"),
        env.DB.prepare(
          "INSERT INTO team_members(team_id,user_id,role,position) VALUES (?,?,'member','starter')",
        ).bind(team.id, member),
      ];
    }).flat(),
  );
  return { client, team };
}

export async function state(response: Response) {
  return (await response.json()) as CheckInResponse;
}

export function statusOf(result: CheckInResponse, teamId: string) {
  return result.registrations.find((item) => item.team.id === teamId);
}

export async function openWindow(
  staff: Client,
  slots: number,
  opensAt?: string,
) {
  return call(`/admin/tournaments/${tournament}/checkin`, staff, "PUT", {
    slots,
    ...(opensAt ? { opensAt } : {}),
  });
}

export async function registerTeam(
  entry: Awaited<ReturnType<typeof captain>>,
  path = "registrations",
) {
  return call(`/tournaments/${tournament}/${path}`, entry.client, "POST", {
    teamId: entry.team.id,
  });
}

export async function lobby(response: Response) {
  return ((await response.json()) as LobbyResponse).lobby as MatchLobby;
}

export async function readyLobby(body: object = {}) {
  const staff = await admin("LobbyAdmin");
  const alpha = await captain(staff, "Alpha", "ALP");
  const bravo = await captain(staff, "Bravo", "BRV");
  await openWindow(staff, 8);
  for (const entry of [alpha, bravo]) {
    await registerTeam(entry);
    await registerTeam(entry, "check-in");
  }
  expect(
    (
      await call(
        `/admin/tournaments/${tournament}/checkin/close`,
        staff,
        "POST",
      )
    ).status,
  ).toBe(200);
  const created = await call(`/admin/matches/${match}/lobby`, staff, "PUT", {
    tournamentId: tournament,
    teamAId: alpha.team.id,
    teamBId: bravo.team.id,
    bestOf: 3,
    faceitMatchId: null,
    nextMatchId: nextMatch,
    nextSlot: "a",
    ...body,
  });
  expect(created.status).toBe(200);
  return { staff, alpha, bravo };
}
