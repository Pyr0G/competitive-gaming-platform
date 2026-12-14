import { expect, it } from "vitest";
import { env } from "cloudflare:workers";
import { applyD1Migrations, reset } from "cloudflare:test";
import type {
  TeamHandoverOffer,
  TeamSummary,
  TeamHandoverPage,
} from "../shared/contracts";
import { legacyPlayer, login, register, request, type Client } from "./client";

async function createTeam(captain: Client, tag: string, game = "cs2") {
  const response = await request(
    "/teams",
    "POST",
    { name: `Team ${tag}`, tag, game },
    captain,
  );
  expect(response.status).toBe(201);
  return (await response.json<{ team: TeamSummary }>()).team.id;
}

async function addMember(team: string, player: Client) {
  await env.DB.prepare(
    "INSERT INTO team_members(team_id, user_id, role) VALUES (?, ?, 'member')",
  )
    .bind(team, player.account.id)
    .run();
}

async function offers(player: Client) {
  const response = await request(
    "/me/team-handovers",
    "GET",
    undefined,
    player,
  );
  expect(response.status).toBe(200);
  return (await response.json<{ offers: TeamHandoverOffer[] }>()).offers;
}

const offerTo = (
  team: string,
  actor: Client,
  nominee: Client,
  reason?: string,
) =>
  request(
    `/teams/${team}/handover`,
    "POST",
    { nomineeId: nominee.account.id, reason },
    actor,
  );

const decide = (id: string, player: Client, decision = "accept") =>
  request(`/me/team-handovers/${id}/${decision}`, "POST", undefined, player);

const withdraw = (team: string, offer: string, actor: Client) =>
  request(`/teams/${team}/handover/${offer}`, "DELETE", undefined, actor);

const erase = (player: Client) =>
  env.DB.prepare(
    "UPDATE users SET deleted_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?",
  )
    .bind(player.account.id)
    .run();

it("requires a current offer to an active member and preserves the roster on acceptance", async () => {
  const captain = await register("CaptainOffer");
  const member = await register("MemberOffer");
  const reader = await register("ReaderOffer");
  const id = await createTeam(captain, "OFR");
  await addMember(id, member);
  expect((await offerTo(id, reader, member)).status).toBe(409);
  expect((await offerTo(id, captain, reader)).status).toBe(409);
  expect((await offerTo(id, captain, member)).status).toBe(200);
  expect(await offers(reader)).toEqual([]);
  const [first] = await offers(member);
  expect(first).toMatchObject({ teamName: null, game: "cs2" });
  expect((await decide(first.id, reader)).status).toBe(409);
  expect((await offerTo(id, captain, member)).status).toBe(200);
  const [second] = await offers(member);
  for (const expectedOfferId of [null, first.id]) {
    expect(
      (
        await request(
          `/teams/${id}/handover`,
          "POST",
          { nomineeId: member.account.id, expectedOfferId },
          captain,
        )
      ).status,
    ).toBe(409);
  }
  expect(await offers(member)).toEqual([second]);
  expect((await decide(first.id, member)).status).toBe(409);
  expect((await withdraw(id, first.id, captain)).status).toBe(409);
  expect((await withdraw(id, second.id, reader)).status).toBe(409);
  expect((await withdraw(id, second.id, captain)).status).toBe(200);
  expect((await decide(second.id, member)).status).toBe(409);
  expect((await offerTo(id, captain, member)).status).toBe(200);
  const [declined] = await offers(member);
  expect((await decide(declined.id, member, "decline")).status).toBe(200);
  expect(await offers(member)).toEqual([]);
  expect((await offerTo(id, captain, member)).status).toBe(200);
  const [third] = await offers(member);
  expect((await decide(third.id, member)).status).toBe(200);
  expect((await decide(third.id, member)).status).toBe(409);
  const team = (
    await (
      await request(`/teams/${id}`, "GET", undefined, member)
    ).json<{ team: TeamSummary }>()
  ).team;
  expect(team).toMatchObject({
    captainId: member.account.id,
    members: [
      { id: member.account.id, role: "captain" },
      { id: captain.account.id, role: "member" },
    ],
  });
  await erase(captain);
  expect(
    await env.DB.prepare("SELECT captain_id FROM teams WHERE id = ?")
      .bind(id)
      .first("captain_id"),
  ).toBe(member.account.id);
});

it("hides and blocks a handover until the offering captain's ban expires", async () => {
  const captain = await register("TimedCaptain");
  const member = await register("TimedMember");
  const admin = await register("TimedModerator");
  await env.DB.prepare("UPDATE users SET is_admin = 1 WHERE id = ?")
    .bind(admin.account.id)
    .run();
  const id = await createTeam(captain, "TIME");
  await addMember(id, member);
  expect((await offerTo(id, captain, member)).status).toBe(200);
  const [offer] = await offers(member);
  const ban = await request(
    `/admin/users/${captain.account.id}/ban`,
    "POST",
    { reason: "Synthetic restriction", durationHours: 1 },
    admin,
  );
  expect(ban.status).toBe(200);
  expect(await offers(member)).toEqual([]);
  expect((await decide(offer.id, member)).status).toBe(409);

  await env.DB.prepare(
    "UPDATE users SET banned_at = '2024-01-01T00:00:00.000Z', banned_until = '2024-01-01T01:00:00.000Z' WHERE id = ?",
  )
    .bind(captain.account.id)
    .run();
  expect(await offers(member)).toEqual([offer]);
  expect((await decide(offer.id, member)).status).toBe(200);
  expect(await offers(member)).toEqual([]);
  expect(
    await env.DB.prepare("SELECT captain_id FROM teams WHERE id = ?")
      .bind(id)
      .first("captain_id"),
  ).toBe(member.account.id);
});

it("disbands solo teams, freezes shared teams and requires a moderator offer accepted by a remaining member", async () => {
  const captain = await register("DepartingCaptain");
  const member = await register("RemainingPlayer");
  const admin = await register("HandoverModerator");
  await env.DB.prepare("UPDATE users SET is_admin = 1 WHERE id = ?")
    .bind(admin.account.id)
    .run();
  const solo = await createTeam(captain, "SOLO");
  await env.DB.prepare("UPDATE teams SET game = NULL WHERE id = ?")
    .bind(solo)
    .run();
  const shared = await createTeam(captain, "SHRD");
  const suspended = await createTeam(captain, "SUSP", "valorant");
  for (const id of [shared, suspended]) await addMember(id, member);
  await env.DB.prepare("UPDATE teams SET status = 'approved'").run();
  await env.DB.prepare(
    "INSERT INTO team_moderation(team_id,status,reason,updated_by) VALUES (?, 'suspended', 'Synthetic reason', ?)",
  )
    .bind(suspended, admin.account.id)
    .run();
  expect((await offerTo(shared, admin, member)).status).toBe(409);
  expect((await offerTo(shared, captain, member)).status).toBe(200);
  const [original] = await offers(member);
  await erase(captain);
  expect(await offers(member)).toEqual([]);
  expect((await decide(original.id, member)).status).toBe(409);
  expect(
    await (await request(`/teams/${solo}`, "GET", undefined, admin)).json(),
  ).toMatchObject({
    team: { archivedAt: expect.any(String), members: [], captainId: null },
  });
  const viewer = await register("HandoverViewer");
  for (const actor of [member, viewer, admin]) {
    expect(
      await (await request(`/teams/${shared}`, "GET", undefined, actor)).json(),
    ).toMatchObject({
      team: {
        frozen: true,
        captainId: null,
        members: [{ id: member.account.id }],
      },
    });
  }
  for (const path of ["/teams", "/search?q=shrd"]) {
    expect(
      await (await request(path, "GET", undefined, viewer)).json(),
    ).toMatchObject({
      teams: [{ id: shared, captainId: null, memberCount: 1 }],
    });
  }
  expect(
    (await request(`/teams/${suspended}`, "GET", undefined, member)).status,
  ).toBe(404);
  expect((await offerTo(shared, member, member)).status).toBe(409);
  const sendAlert = () =>
    request(
      `/admin/teams/${suspended}/alerts`,
      "POST",
      {
        template: "roster",
        message: "Please review the roster.",
        deadlineHours: 24,
      },
      admin,
    );
  expect((await sendAlert()).status).toBe(409);
  expect(
    await env.DB.prepare("SELECT COUNT(*) AS n FROM team_alerts").first("n"),
  ).toBe(0);
  expect(
    await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM moderation_log WHERE action='alert'",
    ).first("n"),
  ).toBe(0);
  const reason = "The remaining roster selected a successor.";
  const audit = async () =>
    (
      await (
        await request("/admin/moderation/log", "GET", undefined, admin)
      ).json<{
        entries: Array<{ action: string; handover?: { outcome: string } }>;
      }>()
    ).entries.filter((entry) => entry.action === "handover");
  expect((await offerTo(suspended, admin, member)).status).toBe(409);
  expect((await offerTo(suspended, admin, member, reason)).status).toBe(200);
  const [firstRecovery] = await offers(member);
  await env.DB.prepare(
    `CREATE TRIGGER reject_handover_decision BEFORE UPDATE OF outcome ON team_handover_outcomes
    BEGIN SELECT RAISE(ABORT, 'Synthetic audit failure'); END`,
  ).run();
  expect((await decide(firstRecovery.id, member, "decline")).status).toBe(500);
  expect(await offers(member)).toEqual([firstRecovery]);
  expect((await audit())[0].handover?.outcome).toBe("pending");
  await env.DB.prepare("DROP TRIGGER reject_handover_decision").run();
  expect((await decide(firstRecovery.id, member, "decline")).status).toBe(200);
  expect((await audit())[0]).toMatchObject({
    actorUsername: admin.account.username,
    reason,
    handover: { nomineeUsername: member.account.username, outcome: "declined" },
  });
  expect((await offerTo(suspended, admin, member, reason)).status).toBe(200);
  expect((await offerTo(suspended, admin, member, reason)).status).toBe(200);
  const [replacement] = await offers(member);
  expect((await audit()).map((entry) => entry.handover?.outcome)).toEqual([
    "pending",
    "cancelled",
    "declined",
  ]);
  await env.DB.prepare("UPDATE users SET is_admin = 1 WHERE id = ?")
    .bind(viewer.account.id)
    .run();
  expect((await withdraw(suspended, replacement.id, viewer)).status).toBe(200);
  expect((await decide(replacement.id, member, "decline")).status).toBe(409);
  expect((await audit())[0]).toMatchObject({
    actorUsername: admin.account.username,
    handover: { decidedByUsername: viewer.account.username },
  });

  expect((await audit())[0].handover?.outcome).toBe("cancelled");
  expect((await offerTo(suspended, admin, member, reason)).status).toBe(200);
  const [recovery] = await offers(member);
  await env.DB.prepare("UPDATE users SET is_admin = 0 WHERE id = ?")
    .bind(admin.account.id)
    .run();
  expect((await decide(recovery.id, member)).status).toBe(409);
  await env.DB.prepare("UPDATE users SET is_admin = 1 WHERE id = ?")
    .bind(admin.account.id)
    .run();
  expect((await decide(recovery.id, member)).status).toBe(200);
  expect(
    await (
      await request(`/teams/${suspended}`, "GET", undefined, member)
    ).json(),
  ).toMatchObject({
    team: {
      frozen: false,
      captainId: member.account.id,
      moderationStatus: "suspended",
    },
  });
  expect((await sendAlert()).status).toBe(201);
  expect((await audit())[0]).toMatchObject({
    actorUsername: admin.account.username,
    reason,
    handover: { nomineeUsername: member.account.username, outcome: "accepted" },
  });
  await erase(member);
  expect((await audit())[0]).toMatchObject({
    teamExists: false,
    actorUsername: admin.account.username,
    handover: { nomineeUsername: "", outcome: "accepted" },
  });
  expect(
    await env.DB.prepare("SELECT COUNT(*) AS count FROM teams").first("count"),
  ).toBe(0);
});

it("pages through all offers without deciding unrelated ones", async () => {
  const captain = await register("CaptainPages");
  const member = await register("NomineePages");
  const teams = Array.from({ length: 21 }, (_, n) => ({
    id: crypto.randomUUID(),
    name: `Page ${n}`,
    tag: `P${n}`,
    offer: crypto.randomUUID(),
  }));
  await env.DB.batch(
    teams.flatMap((team) => [
      env.DB.prepare(
        "INSERT INTO teams(id,name,name_key,tag,tag_key,captain_id) VALUES (?1,?2,lower(?2),?3,lower(?3),?4)",
      ).bind(team.id, team.name, team.tag, captain.account.id),
      env.DB.prepare(
        "INSERT INTO team_members(team_id,user_id,role) VALUES (?,?,'member')",
      ).bind(team.id, member.account.id),
      env.DB.prepare(
        "INSERT INTO team_handover_offers(team_id,nominee_id,offered_by,offer_id) VALUES (?,?,?,?)",
      ).bind(team.id, member.account.id, captain.account.id, team.offer),
    ]),
  );
  const read = async (path: string) =>
    (await request(path, "GET", undefined, member)).json<TeamHandoverPage>();
  const first = await read("/me/team-handovers");
  expect(first.offers).toHaveLength(20);
  expect(first.nextCursor).toBe(first.offers.at(-1)?.teamId);
  const second = await read(`/me/team-handovers?cursor=${first.nextCursor}`);
  expect(second.nextCursor).toBeNull();
  expect(
    [...first.offers, ...second.offers].map((offer) => offer.teamId),
  ).toEqual(teams.map((team) => team.id).sort());
  expect((await decide(second.offers[0].id, member)).status).toBe(200);
  expect(await offers(member)).toEqual(first.offers);
});

it("preserves active moderator offers and prior audit records when upgrading the audit schema", async () => {
  await reset();
  const index = env.TEST_MIGRATIONS.findIndex(({ name }) =>
    name.startsWith("0027"),
  );
  expect(index).toBeGreaterThan(0);
  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS.slice(0, index));
  const captainId = await legacyPlayer("UpgradeCaptain");
  const memberId = await legacyPlayer("UpgradeMember");
  const adminId = await legacyPlayer("UpgradeModerator");
  const team = crypto.randomUUID();
  const oldOffer = crypto.randomUUID();
  await env.DB.batch([
    env.DB.prepare("UPDATE users SET is_admin = 1 WHERE id = ?").bind(adminId),
    env.DB.prepare(
      "INSERT INTO teams(id,name,name_key,tag,tag_key,captain_id) VALUES (?, 'Team UPGD','team upgd','UPGD','upgd',?)",
    ).bind(team, captainId),
    env.DB.prepare(
      "INSERT INTO team_members(team_id,user_id,role) VALUES (?1,?2,'captain'),(?1,?3,'member')",
    ).bind(team, captainId, memberId),
    env.DB.prepare(
      "UPDATE users SET deleted_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?",
    ).bind(captainId),
    env.DB.prepare(
      "INSERT INTO team_handover_offers(team_id,nominee_id,offered_by,offer_id) VALUES (?,?,?,?)",
    ).bind(team, memberId, adminId, oldOffer),
    env.DB.prepare(
      "INSERT INTO moderation_log(id,actor_id,team_id,team_name,action,reason) VALUES (48, ?, ?, 'Team UPGD','review','Original audit reason')",
    ).bind(adminId, team),
  ]);
  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS.slice(index));
  const member = await login("UpgradeMember");
  const admin = await login("UpgradeModerator");
  expect(await offers(member)).toMatchObject([{ id: oldOffer }]);
  expect((await decide(oldOffer, member)).status).toBe(200);
  expect(
    await (
      await request("/admin/moderation/log", "GET", undefined, admin)
    ).json(),
  ).toMatchObject({
    entries: [
      {
        actorUsername: "UpgradeModerator",
        reason: expect.stringMatching(/original reason was not recorded/),
        handover: {
          nomineeUsername: "UpgradeMember",
          decidedByUsername: "UpgradeMember",
          outcome: "accepted",
        },
      },
      { id: 48, reason: "Original audit reason" },
    ],
  });
});

it("requires a matching pending audit entry before a nominee can see or accept a frozen-team offer", async () => {
  const captain = await register("AuditCutoverCaptain");
  const member = await register("AuditCutoverMember");
  const admin = await register("AuditCutoverAdmin");
  await env.DB.prepare("UPDATE users SET is_admin = 1 WHERE id = ?")
    .bind(admin.account.id)
    .run();
  const team = await createTeam(captain, "MIX");
  await addMember(team, member);
  await erase(captain);
  const oldOffer = crypto.randomUUID();
  await env.DB.prepare(
    "INSERT INTO team_handover_offers(team_id,nominee_id,offered_by,offer_id) VALUES (?,?,?,?)",
  )
    .bind(team, member.account.id, admin.account.id, oldOffer)
    .run();
  expect(await offers(member)).toEqual([]);
  expect((await decide(oldOffer, member)).status).toBe(409);
  expect(
    await (await request(`/teams/${team}`, "GET", undefined, admin)).json(),
  ).toMatchObject({ team: { handoverOffer: { id: oldOffer } } });
  expect(
    (await offerTo(team, admin, member, "The roster selected a successor."))
      .status,
  ).toBe(200);
  const [replacement] = await offers(member);
  expect(replacement.id).not.toBe(oldOffer);
  expect((await decide(replacement.id, member)).status).toBe(200);
});
