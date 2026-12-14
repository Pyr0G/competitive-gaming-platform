import { env } from "cloudflare:workers";
import { applyD1Migrations, reset } from "cloudflare:test";
import { expect, it } from "vitest";
import revokeRestoredInvitations from "../docs/revoke-restored-invitations.sql?raw";
import type { Game, TeamDetails, TeamsResponse } from "../shared/contracts";
import type { IssuedInvitation } from "../shared/roster";
import { legacyPlayer, login, register, request, type Client } from "./client";

async function team(captain: Client, tag = "SQD", game: Game = "cs2") {
  const response = await request(
    "/teams",
    "POST",
    { name: `Squad ${tag}`, tag, game },
    captain,
  );
  expect(response.status).toBe(201);
  const {
    team: { id },
  } = await response.json<{ team: { id: string } }>();
  await env.DB.prepare("UPDATE teams SET status = 'approved' WHERE id = ?")
    .bind(id)
    .run();
  return id;
}

async function details(id: string, viewer?: Client) {
  const response = await request(`/teams/${id}`, "GET", undefined, viewer);
  expect(response.status).toBe(200);
  return (await response.json<{ team: TeamDetails }>()).team;
}

const issue = (id: string, captain: Client, expectedId: string | null = null) =>
  request(`/teams/${id}/invitations`, "POST", { expectedId }, captain);

async function invite(id: string, captain: Client) {
  const response = await issue(id, captain);
  expect(response.status).toBe(201);
  return (await response.json<{ invitation: IssuedInvitation }>()).invitation;
}

const redeem = ({ code }: IssuedInvitation, actor: Client, action = "join") =>
  request(`/team-invitations/${action}`, "POST", { code }, actor);

async function denied(response: Response, code = "CONFLICT") {
  expect(response.status).toBe(409);
  expect(await response.json()).toEqual({ error: { code } });
}

it("protects the code, replaces it once and revokes it on suspension", async () => {
  const captain = await register("InvitationCaptain");
  const viewer = await register("InvitationViewer");
  const id = await team(captain);
  const path = `/teams/${id}/invitations`;
  const revoke = (invitation: IssuedInvitation, actor: Client) =>
    request(`${path}/${invitation.id}`, "DELETE", undefined, actor);
  expect((await request(path, "POST", { expectedId: null })).status).toBe(401);
  expect((await issue(id, { ...captain, csrf: "invalid" })).status).toBe(403);
  await denied(await issue(id, viewer));
  const first = await invite(id, captain);
  expect(Date.parse(first.expiresAt) - Date.now()).toBeCloseTo(
    7 * 86400000,
    -5,
  );
  expect((await details(id, captain)).invitation).toEqual({
    id: first.id,
    expiresAt: first.expiresAt,
  });
  expect((await details(id, viewer)).invitation).toBeUndefined();
  expect((await details(id)).invitation).toBeUndefined();
  const stored = await env.DB.prepare("SELECT * FROM team_invitations").first();
  expect(stored?.code_hash).toMatch(/^[a-f0-9]{64}$/);
  expect(JSON.stringify(stored)).not.toContain(first.code);
  await denied(await revoke(first, viewer));
  await denied(await issue(id, captain));
  const responses = await Promise.all([
    issue(id, captain, first.id),
    issue(id, captain, first.id),
  ]);
  expect(responses.map((r) => r.status).sort()).toEqual([201, 409]);
  const success = responses.find((r) => r.status === 201)!;
  const { invitation } = await success.json<{ invitation: IssuedInvitation }>();
  await denied(await revoke(first, captain));
  await denied(await redeem(first, viewer), "INVITATION_REVOKED");
  const peek = await redeem(invitation, viewer, "preview");
  expect(await peek.json()).toEqual({
    team: { id, name: "Squad SQD", tag: "SQD", game: "cs2" },
  });
  expect((await revoke(invitation, captain)).status).toBe(200);
  await denied(await redeem(invitation, viewer), "INVITATION_REVOKED");
  const expired = await invite(id, captain);
  await env.DB.prepare(
    "UPDATE team_invitations SET expires_at = '2020-01-01T00:00:00.000Z'",
  ).run();
  await denied(await redeem(expired, viewer), "INVITATION_EXPIRED");
  const last = await invite(id, captain);
  await env.DB.prepare(
    "INSERT INTO team_moderation(team_id,status,reason,updated_by) VALUES (?,'suspended','Synthetic suspension',?)",
  )
    .bind(id, viewer.account.id)
    .run();
  await denied(await issue(id, captain));
  await env.DB.prepare("DELETE FROM team_moderation").run();
  await denied(await redeem(last, viewer), "INVITATION_REVOKED");
});

it("invalidates invitations recovered from a snapshot taken before revocation", async () => {
  const captain = await register("RecoveryCaptain");
  const viewer = await register("RecoveryViewer");
  const id = await team(captain);
  const original = await invite(id, captain);
  await env.DB.prepare(
    "CREATE TABLE invitation_snapshot AS SELECT * FROM team_invitations",
  ).run();
  const revoke = await request(
    `/teams/${id}/invitations/${original.id}`,
    "DELETE",
    undefined,
    captain,
  );
  expect(revoke.status).toBe(200);
  await denied(await redeem(original, viewer), "INVITATION_REVOKED");
  await env.DB.prepare(
    "INSERT INTO team_invitations SELECT * FROM invitation_snapshot",
  ).run();
  await env.DB.prepare("DROP TABLE invitation_snapshot").run();
  expect((await redeem(original, viewer, "preview")).status).toBe(200);

  await env.DB.prepare(revokeRestoredInvitations).run();
  expect(
    await env.DB.prepare("SELECT COUNT(*) AS n FROM team_invitations").first(
      "n",
    ),
  ).toBe(0);
  await denied(await redeem(original, viewer, "preview"), "INVITATION_REVOKED");
  await denied(await redeem(original, viewer), "INVITATION_REVOKED");
  expect((await details(id)).memberCount).toBe(1);
  expect((await redeem(await invite(id, captain), viewer)).status).toBe(200);
});

it("rolls a failed redemption back and serializes concurrent uses of the same invitation", async () => {
  const captain = await register("ClaimCaptain");
  const a = await register("ClaimFirst");
  const b = await register("ClaimSecond");
  const id = await team(captain);
  const invitation = await invite(id, captain);
  await denied(await redeem(invitation, captain), "TEAM_ALREADY_MEMBER");
  await env.DB.prepare(
    "CREATE TRIGGER fail_use BEFORE UPDATE OF used_at ON team_invitations BEGIN SELECT RAISE(ABORT,'Synthetic failure'); END",
  ).run();
  expect((await redeem(invitation, a)).status).toBe(500);
  expect((await details(id)).memberCount).toBe(1);
  await env.DB.prepare("DROP TRIGGER fail_use").run();
  const results = await Promise.all([
    redeem(invitation, a),
    redeem(invitation, b),
  ]);
  expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
  const winner = results[0].ok ? a : b;
  await denied(
    results.find((r) => !r.ok)!,
    "INVITATION_REVOKED",
  );
  expect(await results.find((r) => r.ok)!.json()).toEqual({ teamId: id });
  await denied(await redeem(invitation, winner), "TEAM_ALREADY_MEMBER");
  expect(await details(id, captain)).toMatchObject({
    memberCount: 2,
    starterPlaces: 3,
    substitutePlaces: 2,
  });
  expect((await details(id, captain)).invitation).toBeUndefined();
});

it("uses the same per-game limit for simultaneous invitations and founding a team", async () => {
  const one = await register("FirstCaptain");
  const other = await register("OtherCaptain");
  const player = await register("DualGamePlayer");
  const a = await invite(await team(one, "FC"), one);
  const b = await invite(await team(other, "OC"), other);
  const results = await Promise.all([redeem(a, player), redeem(b, player)]);
  expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
  await denied(
    results.find((r) => !r.ok)!,
    "TEAM_MEMBERSHIP_LIMIT",
  );
  await denied(
    await request(
      "/teams",
      "POST",
      { name: "Third Team", tag: "THR", game: "cs2" },
      player,
    ),
    "TEAM_MEMBERSHIP_LIMIT",
  );
  const secondGame = await team(one, "VAL", "valorant");
  expect((await redeem(await invite(secondGame, one), player)).status).toBe(
    200,
  );
  expect(
    await env.DB.prepare(
      "SELECT count(*) AS n FROM team_members WHERE user_id = ?",
    )
      .bind(player.account.id)
      .first("n"),
  ).toBe(2);
});

it("migrates existing rosters with the captain starting and counts banned seats against capacity", async () => {
  await reset();
  const index = env.TEST_MIGRATIONS.findIndex((m) => m.name.startsWith("0035"));
  expect(index).toBeGreaterThan(0);
  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS.slice(0, index));
  const founder = await legacyPlayer("VeteranCaptain");
  const id = crypto.randomUUID();
  await env.DB.prepare(
    "INSERT INTO teams(id,name,name_key,tag,tag_key,captain_id,status) VALUES (?,'Squad Old','squad old','OLD','old',?,'approved')",
  )
    .bind(id, founder)
    .run();
  for (let n = 0; n < 7; n++) {
    const user = await legacyPlayer(`Veteran${n}`);
    await env.DB.prepare(
      "INSERT INTO team_members(team_id,user_id,role,joined_at) VALUES (?,?,'member',?)",
    )
      .bind(id, user, `2023-01-0${n + 1}T00:00:00.000Z`)
      .run();
  }
  await env.DB.prepare(
    "INSERT INTO team_members(team_id,user_id,role) VALUES (?,?,'captain')",
  )
    .bind(id, founder)
    .run();
  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS.slice(index));
  const captain = await login("VeteranCaptain");
  const player = await register("NewPlayer");
  const old = await details(id, captain);
  expect(old).toMatchObject({
    memberCount: 8,
    starterPlaces: 0,
    substitutePlaces: 0,
    recruitmentOpen: false,
  });
  expect(
    old.members.filter((m) => m.position === "starter").map((m) => m.username),
  ).toEqual(["VeteranCaptain", "Veteran0", "Veteran1", "Veteran2", "Veteran3"]);
  const starter = old.members[4];
  const substitute = old.members[7];
  const release = await request(
    `/teams/${id}/remove`,
    "POST",
    { memberId: starter.id, joinedAt: starter.joinedAt },
    captain,
  );
  expect(release.status).toBe(200);
  const reserve = old.members[5];
  await env.DB.prepare("UPDATE users SET banned_at = ? WHERE id = ?")
    .bind(new Date().toISOString(), reserve.id)
    .run();
  expect((await details(id, captain)).captainOptions).toMatchObject({
    canMoveToStarter: true,
    canMoveToSubstitute: false,
  });
  expect((await details(id)).captainOptions).toBeUndefined();
  await env.DB.prepare("UPDATE users SET banned_at = NULL WHERE id = ?")
    .bind(reserve.id)
    .run();
  expect(await details(id)).toMatchObject({
    memberCount: 7,
    starterPlaces: 0,
    substitutePlaces: 0,
  });
  await denied(await issue(id, captain), "TEAM_FULL");
  const promote = await request(
    `/teams/${id}/position`,
    "POST",
    {
      memberId: substitute.id,
      joinedAt: substitute.joinedAt,
      position: "starter",
    },
    captain,
  );
  expect(promote.status).toBe(200);
  const last = old.members[6];
  const remove = (actor: Client) =>
    request(
      `/teams/${id}/remove`,
      "POST",
      { memberId: last.id, joinedAt: last.joinedAt },
      actor,
    );
  await denied(await issue(id, captain), "TEAM_FULL");
  await denied(await remove(player));
  expect((await remove(captain)).status).toBe(200);
  await denied(await issue(id, captain));
  await env.DB.prepare("UPDATE teams SET game = 'cs2' WHERE id = ?")
    .bind(id)
    .run();
  const invitation = await invite(id, captain);
  await env.DB.prepare(
    "UPDATE users SET banned_at = ? WHERE username = 'Veteran0'",
  )
    .bind(new Date().toISOString())
    .run();
  await env.DB.prepare(
    "INSERT INTO team_members(team_id,user_id,role,position) VALUES (?,?,'member','substitute')",
  )
    .bind(id, last.id)
    .run();
  await denied(await redeem(invitation, player), "TEAM_FULL");
  await denied(await remove(captain));
  const now = await details(id);
  expect(now).toMatchObject({
    memberCount: 6,
    starterPlaces: 0,
    substitutePlaces: 0,
  });
  const fresh = now.members.find((m) => m.id === last.id)!;
  expect(
    (
      await request(
        `/teams/${id}/remove`,
        "POST",
        { memberId: last.id, joinedAt: fresh.joinedAt },
        captain,
      )
    ).status,
  ).toBe(200);
  expect((await redeem(invitation, player)).status).toBe(200);
  expect(
    (await details(id)).members.find((m) => m.id === player.account.id)
      ?.position,
  ).toBe("substitute");
});

it("enforces captain controls, position limits, atomic swaps and ownership on departure", async () => {
  const captain = await register("ControlCaptain");
  const first = await register("FirstPlayer");
  const second = await register("SecondPlayer");
  const id = await team(captain);
  for (const actor of [first, second])
    expect((await redeem(await invite(id, captain), actor)).status).toBe(200);
  const [founder, a, b] = (await details(id)).members;
  const path = `/teams/${id}`;
  const change = (actor: Client, recruiting: boolean) =>
    request(`${path}/recruitment`, "PATCH", { recruiting }, actor);
  const recruiting = async () =>
    (
      await (
        await request("/teams?recruiting=true", "GET", undefined, first)
      ).json<TeamsResponse>()
    ).teams.map((t) => t.id);
  await denied(await change(first, true));
  expect(await recruiting()).toEqual([]);
  expect((await change(captain, true)).status).toBe(200);
  expect(await recruiting()).toEqual([id]);
  expect((await change(captain, false)).status).toBe(200);
  expect(await recruiting()).toEqual([]);
  const move = (actor: Client, member: typeof a, swap?: typeof a) =>
    request(
      `${path}/position`,
      "POST",
      {
        memberId: member.id,
        joinedAt: member.joinedAt,
        position: "substitute",
        swapWith: swap?.id,
        swapJoinedAt: swap?.joinedAt,
      },
      actor,
    );
  await denied(await move(first, a));
  expect((await move(captain, a)).status).toBe(200);
  await denied(await move(captain, a));
  const results = await Promise.all([move(captain, founder), move(captain, b)]);
  expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
  const starter = results[0].ok ? b : founder;
  await denied(
    await move(captain, starter, {
      ...a,
      joinedAt: "2024-01-01T00:00:00.000Z",
    }),
  );
  expect((await move(captain, starter, a)).status).toBe(200);
  const roster = await details(id);
  expect(
    roster.members.filter((m) => m.position === "starter").map((m) => m.id),
  ).toEqual([a.id]);
  expect(roster.substitutePlaces).toBe(0);
  const leave = (actor: Client, membership: typeof a) =>
    request(`${path}/leave`, "POST", { joinedAt: membership.joinedAt }, actor);
  await denied(await leave(captain, founder));
  await denied(
    await request(
      `${path}/remove`,
      "POST",
      { memberId: founder.id, joinedAt: founder.joinedAt },
      captain,
    ),
  );
  const invitation = await invite(id, captain);
  const offer = await request(
    `${path}/handover`,
    "POST",
    { nomineeId: first.account.id },
    captain,
  );
  const {
    offer: { id: offerId },
  } = await offer.json<{ offer: { id: string } }>();
  expect(
    (
      await request(
        `/me/team-handovers/${offerId}/accept`,
        "POST",
        undefined,
        first,
      )
    ).status,
  ).toBe(200);
  expect((await details(id, first)).invitation).toBeUndefined();
  expect((await leave(captain, founder)).status).toBe(200);
  await denied(await redeem(invitation, captain), "INVITATION_REVOKED");
  await denied(await issue(id, captain));
  await denied(await leave(first, a));
  await env.DB.prepare("UPDATE teams SET status = 'pending' WHERE id = ?")
    .bind(id)
    .run();
  expect((await leave(second, b)).status).toBe(200);
  await denied(await leave(second, b));
  expect(await details(id, first)).toMatchObject({
    memberCount: 1,
    captainId: first.account.id,
  });
});

it("closes a frozen team when its last member leaves and rejects a repeated departure", async () => {
  const captain = await register("DepartingFounder");
  const member = await register("LastMember");
  const id = await team(captain);
  expect((await redeem(await invite(id, captain), member)).status).toBe(200);
  await env.DB.prepare("UPDATE users SET deleted_at = ? WHERE id = ?")
    .bind(new Date().toISOString(), captain.account.id)
    .run();
  const frozen = await details(id, member);
  expect(frozen).toMatchObject({
    memberCount: 1,
    frozen: true,
    captainId: null,
  });
  const leave = (actor: Client) =>
    request(
      `/teams/${id}/leave`,
      "POST",
      { joinedAt: frozen.members[0].joinedAt },
      actor,
    );
  await denied(await leave(await register("UnrelatedPlayer")));
  expect((await leave(member)).status).toBe(200);
  await denied(await leave(member));
  expect(
    await env.DB.prepare("SELECT id FROM teams WHERE id = ?").bind(id).first(),
  ).toBeNull();
  expect(
    await env.DB.prepare("SELECT id FROM team_archives WHERE id = ?")
      .bind(id)
      .first("id"),
  ).toBe(id);
});
