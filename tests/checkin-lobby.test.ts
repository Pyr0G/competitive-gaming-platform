import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createExecutionContext,
  waitOnExecutionContext,
} from "cloudflare:test";
import { env } from "cloudflare:workers";
import app from "../worker/index";
import type { TeamSummary } from "../shared/contracts";
import {
  validSeriesScore,
  type AdminDisputesResponse,
  type CheckInResponse,
  type LobbyResponse,
  type MatchLobby,
} from "../shared/checkin";
import { origin, register, type Client } from "./client";

const tournament = "night-cup";
const match = "night-cup~r1~m1";
const nextMatch = "night-cup~r2~m1";

async function call(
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

async function admin(username: string) {
  const client = await register(username);
  await env.DB.prepare("UPDATE users SET is_admin = 1 WHERE id = ?")
    .bind(client.account.id)
    .run();
  return client;
}

async function captain(staff: Client, username: string, tag: string) {
  const client = await register(username);
  const created = await call("/teams", client, "POST", {
    name: `${username} Squad`,
    tag,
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
  return { client, team };
}

async function state(response: Response) {
  return (await response.json()) as CheckInResponse;
}

function statusOf(result: CheckInResponse, teamId: string) {
  return result.registrations.find((item) => item.team.id === teamId);
}

async function openWindow(staff: Client, slots: number, opensAt?: string) {
  return call(`/admin/tournaments/${tournament}/checkin`, staff, "PUT", {
    slots,
    ...(opensAt ? { opensAt } : {}),
  });
}

async function registerTeam(
  entry: Awaited<ReturnType<typeof captain>>,
  path = "registrations",
) {
  return call(`/tournaments/${tournament}/${path}`, entry.client, "POST", {
    teamId: entry.team.id,
  });
}

async function lobby(response: Response) {
  return ((await response.json()) as LobbyResponse).lobby as MatchLobby;
}

async function readyLobby(body: object = {}) {
  const staff = await admin("LobbyAdmin");
  const alpha = await captain(staff, "Alpha", "ALP");
  const bravo = await captain(staff, "Bravo", "BRV");
  await openWindow(staff, 8);
  for (const entry of [alpha, bravo]) {
    await registerTeam(entry);
    await registerTeam(entry, "check-in");
  }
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

afterEach(() => vi.unstubAllGlobals());

describe("series scores", () => {
  it("accepts only complete best-of results", () => {
    expect(validSeriesScore(1, 1, 0)).toBe(true);
    expect(validSeriesScore(3, 2, 1)).toBe(true);
    expect(validSeriesScore(3, 1, 1)).toBe(false);
    expect(validSeriesScore(3, 2, 2)).toBe(false);
    expect(validSeriesScore(5, 3, 0)).toBe(true);
  });
});

describe("tournament check-in", () => {
  it("fills slots, queues a waitlist and replaces no-shows on close", async () => {
    const staff = await admin("CheckAdmin");
    const empty = await state(await call(`/tournaments/${tournament}/checkin`));
    expect(empty.window).toBeNull();
    expect((await openWindow(await register("NotAdmin"), 2)).status).toBe(403);

    const opened = await state(await openWindow(staff, 2));
    expect(opened.window).toMatchObject({ slots: 2, phase: "open" });
    expect(
      Date.parse(opened.window!.closesAt) - Date.parse(opened.window!.opensAt),
    ).toBe(30 * 60000);

    const one = await captain(staff, "CheckOne", "ONE");
    const two = await captain(staff, "CheckTwo", "TWO");
    const three = await captain(staff, "CheckThree", "THR");
    for (const entry of [one, two, three])
      expect((await registerTeam(entry)).status).toBe(201);
    const duplicate = await registerTeam(one);
    expect(await duplicate.json()).toEqual({
      error: { code: "ALREADY_REGISTERED" },
    });
    const queued = await state(
      await call(`/tournaments/${tournament}/checkin`),
    );
    expect(statusOf(queued, three.team.id)).toMatchObject({
      status: "waitlist",
      waitlistPosition: 1,
    });

    expect((await registerTeam(one, "check-in")).status).toBe(200);
    expect((await registerTeam(three, "check-in")).status).toBe(200);
    const stranger = await call(
      `/tournaments/${tournament}/check-in`,
      await register("Stranger"),
      "POST",
      { teamId: two.team.id },
    );
    expect(stranger.status).toBe(404);

    const closed = await state(
      await call(
        `/admin/tournaments/${tournament}/checkin/close`,
        staff,
        "POST",
      ),
    );
    expect(closed.window?.phase).toBe("closed");
    expect(statusOf(closed, one.team.id)?.status).toBe("checked_in");
    expect(statusOf(closed, two.team.id)?.status).toBe("disqualified_noshow");
    expect(statusOf(closed, three.team.id)).toMatchObject({
      status: "checked_in",
      waitlistPosition: null,
    });

    const late = await registerTeam(await captain(staff, "CheckLate", "LTE"));
    expect(await late.json()).toEqual({ error: { code: "CHECKIN_CLOSED" } });
  });

  it("promotes the waitlist when a team withdraws", async () => {
    const staff = await admin("WithdrawAdmin");
    await openWindow(staff, 2);
    const first = await captain(staff, "WithdrawOne", "WDA");
    const other = await captain(staff, "WithdrawTwo", "WDB");
    const second = await captain(staff, "WithdrawSub", "WDC");
    for (const entry of [first, other, second])
      expect((await registerTeam(entry)).status).toBe(201);
    const left = await state(
      await call(
        `/tournaments/${tournament}/registrations/${first.team.id}`,
        first.client,
        "DELETE",
      ),
    );
    expect(statusOf(left, first.team.id)).toBeUndefined();
    expect(statusOf(left, second.team.id)?.status).toBe("registered");
  });

  it("keeps suspended teams out of check-in, promotion and lobbies", async () => {
    const staff = await admin("SuspendAdmin");
    await openWindow(staff, 2);
    const ready = await captain(staff, "SuspendReady", "SRA");
    const late = await captain(staff, "SuspendLate", "SRB");
    const queued = await captain(staff, "SuspendQueue", "SRC");
    for (const entry of [ready, late, queued])
      expect((await registerTeam(entry)).status).toBe(201);
    expect((await registerTeam(ready, "check-in")).status).toBe(200);
    expect((await registerTeam(queued, "check-in")).status).toBe(200);
    const suspend = env.DB.prepare(
      "INSERT INTO team_moderation (team_id, status, reason, updated_by) VALUES (?, 'suspended', 'Synthetic test', ?)",
    );
    for (const entry of [late, queued])
      await suspend.bind(entry.team.id, staff.account.id).run();

    const blocked = await registerTeam(late, "check-in");
    expect(await blocked.json()).toEqual({
      error: { code: "TEAM_NOT_ELIGIBLE" },
    });
    const closed = await state(
      await call(
        `/admin/tournaments/${tournament}/checkin/close`,
        staff,
        "POST",
      ),
    );
    expect(statusOf(closed, queued.team.id)?.status).toBe("waitlist");

    await suspend.bind(ready.team.id, staff.account.id).run();
    const lobbySetup = await call(
      `/admin/matches/${match}/lobby`,
      staff,
      "PUT",
      {
        tournamentId: tournament,
        teamAId: ready.team.id,
        teamBId: null,
        bestOf: 1,
        faceitMatchId: null,
        nextMatchId: null,
        nextSlot: null,
      },
    );
    expect(await lobbySetup.json()).toEqual({
      error: { code: "TEAM_NOT_CHECKED_IN" },
    });
  });

  it("rejects early check-in and finalizes an expired window on read", async () => {
    const staff = await admin("ScheduleAdmin");
    const team = await captain(staff, "Scheduled", "SCH");
    const later = new Date(Date.now() + 3600000).toISOString();
    const scheduled = await state(await openWindow(staff, 4, later));
    expect(scheduled.window?.phase).toBe("scheduled");
    await registerTeam(team);
    const early = await registerTeam(team, "check-in");
    expect(await early.json()).toEqual({ error: { code: "CHECKIN_CLOSED" } });

    await env.DB.prepare(
      "UPDATE tournament_checkins SET opens_at = ?, closes_at = ? WHERE tournament_id = ?",
    )
      .bind(
        new Date(Date.now() - 7200000).toISOString(),
        new Date(Date.now() - 3600000).toISOString(),
        tournament,
      )
      .run();
    const finalized = await state(
      await call(`/tournaments/${tournament}/checkin`),
    );
    expect(finalized.window?.finalizedAt).toBeTypeOf("string");
    expect(statusOf(finalized, team.team.id)?.status).toBe(
      "disqualified_noshow",
    );
  });
});

describe("match lobby", () => {
  it("verifies matching captain reports and advances the winner", async () => {
    const { alpha, bravo } = await readyLobby();
    const path = `/matches/${match}/lobby/report`;
    const outsider = await call(path, await register("Outsider"), "POST", {
      scoreA: 2,
      scoreB: 1,
    });
    expect(outsider.status).toBe(403);
    const invalid = await call(path, alpha.client, "POST", {
      scoreA: 1,
      scoreB: 1,
    });
    expect(await invalid.json()).toEqual({ error: { code: "INVALID_SCORE" } });

    const first = await lobby(
      await call(path, alpha.client, "POST", { scoreA: 2, scoreB: 1 }),
    );
    expect(first).toMatchObject({ status: "open", reports: [{ side: "a" }] });
    const view = (await (
      await call(`/matches/${match}/lobby`, bravo.client)
    ).json()) as LobbyResponse;
    expect(view.viewerSide).toBe("b");

    const verified = await lobby(
      await call(path, bravo.client, "POST", { scoreA: 2, scoreB: 1 }),
    );
    expect(verified).toMatchObject({
      status: "verified",
      scoreA: 2,
      scoreB: 1,
      winner: "a",
    });
    const next = await lobby(await call(`/matches/${nextMatch}/lobby`));
    expect(next.teamA?.id).toBe(alpha.team.id);
    expect(next.teamB).toBeNull();

    const locked = await call(path, alpha.client, "POST", {
      scoreA: 2,
      scoreB: 0,
    });
    expect(await locked.json()).toEqual({ error: { code: "LOBBY_LOCKED" } });
  });

  it("opens a dispute on mismatched reports and lets an admin resolve it", async () => {
    const { staff, alpha, bravo } = await readyLobby();
    const path = `/matches/${match}/lobby/report`;
    await call(path, alpha.client, "POST", { scoreA: 2, scoreB: 0 });
    const disputed = await lobby(
      await call(path, bravo.client, "POST", { scoreA: 1, scoreB: 2 }),
    );
    expect(disputed.status).toBe("disputed");
    expect(disputed.dispute).toMatchObject({
      reason: "score_mismatch",
      status: "open",
    });

    expect((await call("/admin/disputes", alpha.client)).status).toBe(403);
    const queue = (await (
      await call("/admin/disputes", staff)
    ).json()) as AdminDisputesResponse;
    expect(queue.disputes).toHaveLength(1);
    expect(queue.disputes[0].lobby.reports).toHaveLength(2);

    const resolvePath = `/admin/disputes/${queue.disputes[0].id}/resolve`;
    const bad = await call(resolvePath, staff, "POST", {
      scoreA: 1,
      scoreB: 1,
      note: "Checked the demo.",
    });
    expect(bad.status).toBe(400);
    const resolved = (await (
      await call(resolvePath, staff, "POST", {
        scoreA: 0,
        scoreB: 2,
        note: "Checked the demo.",
      })
    ).json()) as { lobby: MatchLobby };
    expect(resolved.lobby).toMatchObject({ status: "verified", winner: "b" });
    const next = await lobby(await call(`/matches/${nextMatch}/lobby`));
    expect(next.teamA?.id).toBe(bravo.team.id);
    const again = await call(resolvePath, staff, "POST", {
      scoreA: 0,
      scoreB: 2,
      note: "Checked the demo.",
    });
    expect(await again.json()).toEqual({
      error: { code: "DISPUTE_RESOLVED" },
    });
  });

  it("accepts a captain dispute with an HTTPS screenshot only", async () => {
    const { alpha, bravo } = await readyLobby();
    const path = `/matches/${match}/lobby/dispute`;
    const insecure = await call(path, alpha.client, "POST", {
      reason: "Opponent used a substitute.",
      proofUrl: "http://example.com/proof.png",
    });
    expect(insecure.status).toBe(400);
    const created = await call(path, alpha.client, "POST", {
      reason: "Opponent used a substitute.",
      proofUrl: "https://example.com/proof.png",
    });
    expect(created.status).toBe(201);
    const body = (await created.json()) as { lobby: MatchLobby };
    expect(body.lobby).toMatchObject({
      status: "disputed",
      dispute: { side: "a", proofUrl: "https://example.com/proof.png" },
    });
    const second = await call(path, bravo.client, "POST", {
      reason: "We disagree.",
    });
    expect(await second.json()).toEqual({ error: { code: "DISPUTE_OPEN" } });
  });

  it("only assigns checked-in teams", async () => {
    const staff = await admin("AssignAdmin");
    const alpha = await captain(staff, "AssignA", "ASA");
    const bravo = await captain(staff, "AssignB", "ASB");
    await openWindow(staff, 8);
    await registerTeam(alpha);
    const response = await call(`/admin/matches/${match}/lobby`, staff, "PUT", {
      tournamentId: tournament,
      teamAId: alpha.team.id,
      teamBId: bravo.team.id,
      bestOf: 1,
      faceitMatchId: null,
      nextMatchId: null,
      nextSlot: null,
    });
    expect(await response.json()).toEqual({
      error: { code: "TEAM_NOT_CHECKED_IN" },
    });
  });

  it("syncs a FACEIT result from the sandbox and from the live API", async () => {
    const { alpha, bravo } = await readyLobby({
      faceitMatchId: "1-demo-match",
    });
    const sandbox = await lobby(
      await call(`/matches/${match}/lobby/sync`, alpha.client, "POST"),
    );
    expect(sandbox.faceit).toMatchObject({
      matchId: "1-demo-match",
      state: "finished",
      source: "sandbox",
    });
    expect(
      validSeriesScore(3, sandbox.faceit!.scoreA!, sandbox.faceit!.scoreB!),
    ).toBe(true);

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const request = new Request(input, init);
        expect(request.url).toBe(
          "https://open.faceit.com/data/v4/matches/1-demo-match",
        );
        expect(request.headers.get("Authorization")).toBe(
          "Bearer synthetic-key",
        );
        return Response.json({
          status: "FINISHED",
          results: { score: { faction1: 0, faction2: 2 } },
        });
      }),
    );
    const live = await lobby(
      await call(
        `/matches/${match}/lobby/sync`,
        bravo.client,
        "POST",
        undefined,
        {
          FACEIT_API_KEY: "synthetic-key",
        },
      ),
    );
    expect(live.faceit).toMatchObject({ scoreA: 0, scoreB: 2, source: "live" });
  });
});
