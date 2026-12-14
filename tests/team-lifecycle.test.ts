import { env } from "cloudflare:workers";
import { expect, it } from "vitest";
import type {
  PlayerTeamsResponse,
  TeamDetails,
  TeamSummary,
} from "../shared/contracts";
import { teamIconSize } from "../shared/team-icon";
import { login, register, request, type Client } from "./client";

async function create(captain: Client, tag: string, game = "cs2") {
  const response = await request(
    "/teams",
    "POST",
    { name: `Club ${tag}`, tag, game },
    captain,
  );
  expect(response.status).toBe(201);
  const { team } = await response.json<{ team: TeamSummary }>();
  await env.DB.prepare("UPDATE teams SET status='approved' WHERE id=?")
    .bind(team.id)
    .run();
  return team;
}

it("reserves one team per game even for concurrent creations and prevents conflicting resubmission", async () => {
  const captain = await register("TwoGames");
  const attempts = await Promise.all(
    ["AAA", "BBB"].map((tag) =>
      request("/teams", "POST", { name: `Name ${tag}`, tag }, captain),
    ),
  );
  expect(attempts.map((r) => r.status).sort()).toEqual([201, 409]);
  expect(await attempts.find((r) => r.status === 409)!.json()).toMatchObject({
    error: { code: "TEAM_MEMBERSHIP_LIMIT" },
  });
  const first = (
    await attempts.find((r) => r.status === 201)!.json<{ team: TeamSummary }>()
  ).team;
  const second = await create(captain, "CCC", "valorant");
  await env.DB.prepare("UPDATE teams SET status='rejected' WHERE id=?")
    .bind(first.id)
    .run();
  expect(
    (
      await request(
        `/teams/${first.id}/resubmit`,
        "POST",
        { name: first.name, tag: first.tag, game: "valorant" },
        captain,
      )
    ).status,
  ).toBe(409);
  expect(
    await (await request(`/players/${captain.account.id}/teams`)).json(),
  ).toMatchObject({ teams: [{ id: second.id, position: "starter" }] });
  expect((await request("/teams")).status).toBe(401);
  expect((await request("/search?q=club")).status).toBe(401);
});

it("checks captain settings and stale edits, withdraws invitations and hides unreviewed content while leaving remains possible", async () => {
  const captain = await register("SettingsFounder");
  const member = await register("SettingsPlayer");
  const other = await register("SettingsOther");
  const { id } = await create(captain, "SET");
  const base = `/teams/${id}`;
  const memberships = `/players/${member.account.id}/teams`;
  await env.DB.prepare(
    "INSERT INTO team_members(team_id,user_id,role) VALUES(?,?,'member')",
  )
    .bind(id, member.account.id)
    .run();
  const invited = await request(
    base + "/invitations",
    "POST",
    { expectedId: null },
    captain,
  );
  const { invitation } = await invited.json<{ invitation: { code: string } }>();
  const edits = {
    name: "Review this",
    tag: "EDIT",
    expectedRevision: 0,
    game: "cs2",
  };
  const edit = (client: Client, patch = {}) =>
    request(base + "/settings", "PATCH", { ...edits, ...patch }, client);
  expect((await edit(member)).status).toBe(409);
  expect((await edit({ ...captain, csrf: "" })).status).toBe(403);
  expect((await edit(captain, { game: "valorant" })).status).toBe(409);
  expect((await edit(captain, { expectedRevision: 1 })).status).toBe(409);
  expect((await edit(captain)).status).toBe(200);
  expect((await edit(captain)).status).toBe(409);
  expect((await request(base)).status).toBe(404);
  expect((await request(base, "GET", undefined, member)).status).toBe(404);
  expect(await (await request(memberships)).json()).toEqual({
    teams: [],
    nextCursor: null,
  });
  const own = await (
    await request(memberships, "GET", undefined, member)
  ).json<PlayerTeamsResponse>();
  expect(own.teams).toMatchObject([
    { id, hidden: true, name: "", tag: "", iconPixels: null },
  ]);
  expect(
    (
      await request(
        base + "/leave",
        "POST",
        { joinedAt: own.teams[0].joinedAt },
        member,
      )
    ).status,
  ).toBe(200);
  await env.DB.prepare("UPDATE teams SET status='approved' WHERE id=?")
    .bind(id)
    .run();
  expect(
    await (
      await request(
        "/team-invitations/join",
        "POST",
        { code: invitation.code },
        other,
      )
    ).json(),
  ).toMatchObject({ error: { code: "INVITATION_REVOKED" } });
  expect(await (await request(base)).json()).toMatchObject({
    team: { id, name: edits.name, memberCount: 1 },
  });
});

it("rejects a stale rename after an icon-only change is approved and accepts a refreshed edit", async () => {
  const captain = await register("IconCaptain");
  const admin = await register("IconReviewer");
  await env.DB.prepare("UPDATE users SET is_admin = 1 WHERE id = ?")
    .bind(admin.account.id)
    .run();
  const { id, name, tag, game, captainId } = await create(captain, "ART");
  const base = `/teams/${id}`;
  const details = async () => {
    const response = await request(base, "GET", undefined, captain);
    expect(response.status).toBe(200);
    return (await response.json<{ team: TeamDetails }>()).team;
  };
  const edit = (body: object) =>
    request(base + "/settings", "PATCH", body, captain);
  const rename = (snapshot: TeamDetails) =>
    edit({
      name: "Renamed Club",
      tag,
      game,
      iconPixels: snapshot.iconPixels,
      expectedRevision: snapshot.captainOptions?.settingsRevision,
    });
  const original = await details();
  const iconPixels = btoa("x".repeat(teamIconSize * teamIconSize * 4));
  const artwork = { name, tag, game, iconPixels };
  expect((await edit(artwork)).status).toBe(400);
  expect(
    (
      await edit({
        ...artwork,
        expectedRevision: original.captainOptions?.settingsRevision,
      })
    ).status,
  ).toBe(200);
  const approval = await request(
    `/admin/teams/${id}/approve`,
    "POST",
    { ...artwork, captainId },
    admin,
  );
  expect(approval.status).toBe(200);
  expect((await rename(original)).status).toBe(409);
  const current = await details();
  expect(current).toMatchObject({ ...artwork, status: "approved" });
  expect((await rename(current)).status).toBe(200);
  expect(await details()).toMatchObject({ name: "Renamed Club", iconPixels });
});

it("archives the final roster atomically, releases names and memberships, and erases historical player references", async () => {
  const founder = await register("ClosingFounder");
  const member = await register("ClosingMember");
  const { id, name, tag } = await create(founder, "END");
  await env.DB.prepare(
    "INSERT INTO team_members(team_id,user_id,role) VALUES(?,?,'member')",
  )
    .bind(id, member.account.id)
    .run();
  const close = (actor: Client, expected = name) =>
    request(`/teams/${id}/close`, "POST", { name: expected, tag }, actor);
  expect((await close(member)).status).toBe(409);
  expect((await close(founder, "Stale name")).status).toBe(409);
  await env.DB.prepare(
    "CREATE TRIGGER archive_failure BEFORE INSERT ON archived_team_members BEGIN SELECT RAISE(ABORT,'Synthetic failure'); END",
  ).run();
  expect((await close(founder)).status).toBe(500);
  expect(await (await request(`/teams/${id}`)).json()).toMatchObject({
    team: { memberCount: 2 },
  });
  await env.DB.prepare("DROP TRIGGER archive_failure").run();
  expect((await close(founder)).status).toBe(200);
  expect((await close(founder)).status).toBe(409);
  const archive = (
    await (await request(`/teams/${id}`)).json<{ team: TeamDetails }>()
  ).team;
  expect(archive).toMatchObject({
    name,
    tag,
    archivedAt: expect.any(String),
    members: [],
    captainId: null,
    iconPixels: null,
  });
  expect(
    (await create(await login(founder.account.username), tag)).id,
  ).not.toEqual(id);
  expect(
    await env.DB.prepare(
      "SELECT count(*) AS n FROM archived_team_members WHERE team_id=?",
    )
      .bind(id)
      .first("n"),
  ).toBe(2);
  await env.DB.prepare("UPDATE users SET deleted_at=? WHERE id=?")
    .bind(new Date().toISOString(), member.account.id)
    .run();
  expect(
    await env.DB.prepare(
      "SELECT count(user_id) AS n FROM archived_team_members WHERE team_id=?",
    )
      .bind(id)
      .first("n"),
  ).toBe(1);
});

it("paginates all visible legacy memberships without returning suspended or pending team details", async () => {
  const owner = await register("LegacyRoster");
  const user = owner.account.id;
  const ids = Array.from({ length: 24 }, () => crypto.randomUUID());
  await env.DB.batch(
    ids.flatMap((id, i) => [
      env.DB.prepare(
        "INSERT INTO teams(id,name,name_key,tag,tag_key,captain_id,status) VALUES(?1,?2,lower(?2),?3,lower(?3),?4,?5)",
      ).bind(
        id,
        "Legacy team " + i,
        "T" + i,
        user,
        i === 0 ? "pending" : "approved",
      ),
      env.DB.prepare(
        "INSERT INTO team_members(team_id,user_id,role) VALUES(?,?,'captain')",
      ).bind(id, user),
    ]),
  );
  await env.DB.prepare(
    "INSERT INTO team_moderation(team_id,status,reason,updated_by) VALUES(?,'suspended','Synthetic reason',?)",
  )
    .bind(ids[1], user)
    .run();
  const path = `/players/${user}/teams`;
  const first = await (await request(path)).json<PlayerTeamsResponse>();
  expect(first.teams).toHaveLength(20);
  const last = await (
    await request(path + "?cursor=" + first.nextCursor)
  ).json<PlayerTeamsResponse>();
  expect(last.nextCursor).toBeNull();
  expect([...first.teams, ...last.teams].map((team) => team.id).sort()).toEqual(
    ids.slice(2).sort(),
  );
  expect((await request(path + "?cursor=invalid")).status).toBe(400);
});
