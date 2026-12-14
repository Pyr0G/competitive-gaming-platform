import { expect, it } from "vitest";
import { env } from "cloudflare:workers";
import {
  admin,
  call,
  captain,
  lobby,
  match,
  nextMatch,
  readyLobby,
  registerTeam,
  tournament,
} from "./checkin-fixtures";
import type { Client } from "./client";

type Entry = Awaited<ReturnType<typeof captain>>;

async function draw(slots: number, format = "single_elimination") {
  const staff = await admin("BracketAdmin");
  const open = await call(
    `/admin/tournaments/${tournament}/checkin`,
    staff,
    "PUT",
    { slots, format },
  );
  expect(open.status).toBe(200);
  const teams: Entry[] = [];
  for (let i = 1; i <= slots; i++) {
    const entry = await captain(staff, "Squad" + i, "SQ" + i);
    expect((await registerTeam(entry)).status).toBe(201);
    expect((await registerTeam(entry, "check-in")).status).toBe(200);
    teams.push(entry);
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
  return { staff, teams };
}

function assign(
  staff: Client,
  id: string,
  a: Entry,
  b: Entry,
  next: string | null = null,
) {
  return call(`/admin/matches/${id}/lobby`, staff, "PUT", {
    tournamentId: tournament,
    teamAId: a.team.id,
    teamBId: b.team.id,
    bestOf: 5,
    faceitMatchId: null,
    nextMatchId: next,
    nextSlot: next ? "a" : null,
  });
}

function report(id: string, team: Entry, wins = 2) {
  return call(`/matches/${id}/lobby/report`, team.client, "POST", {
    scoreA: wins,
    scoreB: 1,
  });
}

async function play(id: string, a: Entry, b: Entry) {
  expect((await report(id, a, 3)).status).toBe(200);
  const verified = await lobby(await report(id, b, 3));
  expect(verified).toMatchObject({
    status: "verified",
    winner: "a",
    teamA: { id: a.team.id },
    teamB: { id: b.team.id },
  });
  return verified;
}

it("advances all eight teams through a draw without a semifinal edit and preserves BO5 history", async () => {
  const { staff, teams } = await draw(8);
  for (let i = 0; i < 4; i++) {
    const id = `${tournament}~r1~m${i + 1}`;
    const a = teams[2 * i],
      b = teams[2 * i + 1];
    expect((await assign(staff, id, a, b)).status).toBe(200);
    await play(id, a, b);
    if (i === 0) {
      const reseed = await assign(staff, `${tournament}~r2~m2`, b, teams[5]);
      expect(reseed.status).toBe(409);
      const dispute = await call(
        `/matches/${nextMatch}/lobby/dispute`,
        a.client,
        "POST",
        { reason: "Review this match" },
      );
      expect(await dispute.json()).toEqual({
        error: { code: "LOBBY_NOT_READY" },
      });
      expect((await assign(staff, nextMatch, b, a)).status).toBe(409);
    }
  }
  const final = `${tournament}~r3~m1`;
  expect((await play(nextMatch, teams[0], teams[2])).nextMatchId).toBe(final);
  await play(`${tournament}~r2~m2`, teams[4], teams[6]);
  expect((await play(final, teams[0], teams[4])).nextMatchId).toBeNull();
  const end = await call(
    `/admin/tournaments/${tournament}/checkin/end`,
    staff,
    "POST",
    { status: "completed" },
  );
  expect(end.status).toBe(200);
  const history = await call(`/teams/${teams[0].team.id}/history`);
  const { events } = (await history.json()) as { events: unknown[] };
  expect(events).toHaveLength(3);
  for (const event of events)
    expect(event).toMatchObject({
      bestOf: 5,
      status: "completed",
      result: { score: 3, opponentScore: 1 },
    });
  expect(
    await env.DB.prepare("SELECT COUNT(*) AS n FROM active_team_locks").first(
      "n",
    ),
  ).toBe(0);
});

it("retains the confirmed side without disclosing a closed team", async () => {
  const { staff, teams } = await draw(2);
  const [first, second] = teams;
  expect((await assign(staff, match, first, second)).status).toBe(200);
  await play(match, first, second);
  expect(
    (
      await call(
        `/admin/tournaments/${tournament}/checkin/end`,
        staff,
        "POST",
        { status: "completed" },
      )
    ).status,
  ).toBe(200);
  const { id, name, tag } = first.team;
  expect(
    (await call(`/teams/${id}/close`, first.client, "POST", { name, tag }))
      .status,
  ).toBe(200);
  const result = await lobby(await call(`/matches/${match}/lobby`));
  expect(result).toMatchObject({
    teamA: null,
    winner: "a",
    scoreA: 3,
    scoreB: 1,
    status: "verified",
  });
  expect(JSON.stringify(result)).not.toContain(id);
  expect(JSON.stringify(result)).not.toContain(name);
});

it("keeps a round-robin draw independent of each winner", async () => {
  const { staff, teams } = await draw(4, "round_robin");
  expect(
    (await assign(staff, match, teams[0], teams[1], nextMatch)).status,
  ).toBe(400);
  expect((await assign(staff, match, teams[0], teams[1])).status).toBe(200);
  expect((await assign(staff, nextMatch, teams[2], teams[0])).status).toBe(200);
  expect((await play(match, teams[0], teams[1])).nextMatchId).toBeNull();
  expect(await lobby(await call(`/matches/${nextMatch}/lobby`))).toMatchObject({
    teamA: { id: teams[2].team.id },
    teamB: { id: teams[0].team.id },
    status: "open",
  });
});

it("rolls back a report and a dispute decision when the destination is occupied or locked", async () => {
  const { staff, alpha, bravo } = await readyLobby();
  await report(match, alpha);
  await env.DB.prepare("UPDATE match_lobbies SET team_a_id=? WHERE match_id=?")
    .bind(bravo.team.id, nextMatch)
    .run();
  expect((await report(match, bravo)).status).toBe(409);
  expect(
    await lobby(await call(`/matches/${match}/lobby`, staff)),
  ).toMatchObject({ status: "open", reports: [{ side: "a" }] });
  expect(
    await env.DB.prepare("SELECT id FROM lineup_results").first(),
  ).toBeNull();
  const dispute = await lobby(
    await call(`/matches/${match}/lobby/dispute`, alpha.client, "POST", {
      reason: "Score needs review",
    }),
  );
  await env.DB.prepare(
    "UPDATE match_lobbies SET team_a_id=NULL,status='disputed' WHERE match_id=?",
  )
    .bind(nextMatch)
    .run();
  const resolve = () =>
    call(`/admin/disputes/${dispute.dispute!.id}/resolve`, staff, "POST", {
      scoreA: 2,
      scoreB: 1,
      note: "Reviewed the score",
    });
  expect((await resolve()).status).toBe(409);
  expect(
    await lobby(await call(`/matches/${match}/lobby`, staff)),
  ).toMatchObject({ status: "disputed", dispute: { status: "open" } });
  await env.DB.prepare(
    "UPDATE match_lobbies SET status='open' WHERE match_id=?",
  )
    .bind(nextMatch)
    .run();
  expect((await resolve()).status).toBe(200);
});

it("serializes the second report with a manual dispute", async () => {
  const { staff, alpha, bravo } = await readyLobby();
  await report(match, alpha);
  const results = await Promise.all([
    report(match, bravo),
    call(`/matches/${match}/lobby/dispute`, alpha.client, "POST", {
      reason: "Score needs review",
    }),
  ]);
  expect(results.filter((result) => result.ok)).toHaveLength(1);
  const current = await lobby(await call(`/matches/${match}/lobby`, staff));
  const next = await lobby(await call(`/matches/${nextMatch}/lobby`, staff));
  if (current.status === "verified") {
    expect(current.dispute).toBeNull();
    expect(next.teamA?.id).toBe(alpha.team.id);
  } else {
    expect(current).toMatchObject({
      status: "disputed",
      dispute: { status: "open" },
    });
    expect(next.teamA).toBeNull();
  }
});

it("clears previous reports on an open lobby edit", async () => {
  const { staff, alpha, bravo } = await readyLobby();
  await report(match, alpha);
  const resaved = await assign(staff, match, bravo, alpha);
  expect(resaved.status).toBe(200);
  expect(await lobby(resaved)).toMatchObject({
    status: "open",
    reports: [],
    bestOf: 5,
  });
});
