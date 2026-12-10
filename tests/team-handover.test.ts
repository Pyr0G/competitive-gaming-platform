import { expect, it } from "vitest";
import { env } from "cloudflare:workers";
import type { TeamHandoverOffer, TeamSummary } from "../shared/contracts";
import { register, request, type Client } from "./client";

async function createTeam(captain: Client, tag: string) {
  const response = await request(
    "/teams",
    "POST",
    { name: `Team ${tag}`, tag },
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

const offerTo = (team: string, actor: Client, nominee: Client) =>
  request(
    `/teams/${team}/handover`,
    "POST",
    { nomineeId: nominee.account.id },
    actor,
  );

const decide = (id: string, player: Client, decision = "accept") =>
  request(`/me/team-handovers/${id}/${decision}`, "POST", undefined, player);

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
  expect((await decide(first.id, reader)).status).toBe(409);
  expect((await offerTo(id, captain, member)).status).toBe(200);
  const [second] = await offers(member);
  expect((await decide(first.id, member)).status).toBe(409);
  expect((await decide(second.id, member, "decline")).status).toBe(200);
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

it("disbands solo teams, freezes shared teams and requires a moderator offer accepted by a remaining member", async () => {
  const captain = await register("DepartingCaptain");
  const member = await register("RemainingPlayer");
  const admin = await register("HandoverModerator");
  await env.DB.prepare("UPDATE users SET is_admin = 1 WHERE id = ?")
    .bind(admin.account.id)
    .run();
  const solo = await createTeam(captain, "SOLO");
  const shared = await createTeam(captain, "SHRD");
  const suspended = await createTeam(captain, "SUSP");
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
    (await request(`/teams/${solo}`, "GET", undefined, admin)).status,
  ).toBe(404);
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
  expect((await offerTo(suspended, admin, member)).status).toBe(200);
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
  await erase(member);
  expect(
    await env.DB.prepare("SELECT COUNT(*) AS count FROM teams").first("count"),
  ).toBe(0);
});
