import { expect, it } from "vitest";
import { env } from "cloudflare:workers";
import { applyD1Migrations, reset } from "cloudflare:test";
import type {
  AdminAction,
  TeamDetails,
  TeamSummary,
  TeamsResponse,
} from "../shared/contracts";
import { teamIconSize } from "../shared/team-icon";
import type { ModeratedTeamsResponse } from "../shared/moderation";
import { legacyPlayer, login, register, request, type Client } from "./client";

it("lets only the captain correct a rejected team and preserves its roster and identifiers", async () => {
  const captain = await register("CaptainReview");
  const admin = await register("ModeratorReview");
  await env.DB.prepare("UPDATE users SET is_admin = 1 WHERE id = ?")
    .bind(admin.account.id)
    .run();
  const submission = {
    name: "Review Team",
    tag: "CHECK",
    game: "cs2",
    iconPixels: null,
  };
  const created = await request("/teams", "POST", submission, captain);
  expect(created.status).toBe(201);
  const { team } = (await created.json()) as { team: TeamSummary };
  expect(team).toMatchObject({
    status: "pending",
    game: "cs2",
    iconPixels: null,
  });
  const teams = async (path: string, client: Client) => {
    const response = await request(path, "GET", undefined, client);
    expect(response.status).toBe(200);
    return ((await response.json()) as TeamsResponse).teams;
  };
  expect(await teams("/admin/teams/pending", admin)).toEqual([team]);
  const reviewed = { ...submission, captainId: team.captainId };
  expect(
    (await request(`/admin/teams/${team.id}/reject`, "POST", reviewed, admin))
      .status,
  ).toBe(200);
  expect(await teams("/admin/teams/pending", admin)).toEqual([]);
  expect(await teams("/teams", admin)).toEqual([]);
  expect(await teams("/teams", captain)).toEqual([
    expect.objectContaining({ id: team.id, status: "rejected" }),
  ]);
  const iconPixels = btoa("x".repeat(teamIconSize * teamIconSize * 4));
  const edited = { ...submission, game: "valorant", iconPixels };
  const revisedReview = { ...edited, captainId: team.captainId };
  const resubmit = (actor: Client) =>
    request(`/teams/${team.id}/resubmit`, "POST", edited, actor);
  expect((await resubmit(admin)).status).toBe(409);
  expect((await resubmit(captain)).status).toBe(200);
  expect((await resubmit(captain)).status).toBe(409);
  expect(await teams("/admin/teams/pending", admin)).toEqual([
    { ...team, game: "valorant", iconPixels },
  ]);
  expect(
    (
      await request(
        `/admin/teams/${team.id}/approve`,
        "POST",
        { ...reviewed, iconPixels },
        admin,
      )
    ).status,
  ).toBe(409);
  expect(
    (
      await request(
        `/admin/teams/${team.id}/approve`,
        "POST",
        { ...revisedReview, iconPixels: null },
        admin,
      )
    ).status,
  ).toBe(409);
  expect(
    (
      await request(
        `/admin/teams/${team.id}/approve`,
        "POST",
        revisedReview,
        admin,
      )
    ).status,
  ).toBe(200);
  expect((await resubmit(captain)).status).toBe(409);
  expect(await teams("/teams?q=review&game=cs2", admin)).toEqual([]);
  expect(await teams("/teams?q=review&game=valorant", admin)).toMatchObject([
    { id: team.id, game: "valorant" },
  ]);
  expect(await teams("/search?q=review", admin)).toMatchObject([
    { id: team.id, game: "valorant" },
  ]);
  const published = await request(`/teams/${team.id}`, "GET", undefined, admin);
  expect(published.status).toBe(200);
  expect(
    ((await published.json()) as { team: TeamDetails }).team,
  ).toMatchObject({
    ...team,
    status: "approved",
    game: "valorant",
    iconPixels,
    members: [
      expect.objectContaining({ id: captain.account.id, role: "captain" }),
    ],
  });
});

it("requires the captain reviewed by the moderator to still own the pending team", async () => {
  const captain = await register("ReviewedCaptain");
  const member = await register("ReviewedSuccessor");
  const admin = await register("CaptainReviewer");
  await env.DB.prepare("UPDATE users SET is_admin = 1 WHERE id = ?")
    .bind(admin.account.id)
    .run();
  const submission = { name: "Handover Review", tag: "HREV", game: "cs2" };
  const created = await request("/teams", "POST", submission, captain);
  const { team } = await created.json<{ team: TeamSummary }>();
  const pending = async () => {
    const response = await request(
      "/admin/teams/pending",
      "GET",
      undefined,
      admin,
    );
    expect(response.status).toBe(200);
    return (await response.json<TeamsResponse>()).teams[0];
  };
  const decision = (action: string, snapshot: object) =>
    request(`/admin/teams/${team.id}/${action}`, "POST", snapshot, admin);
  const previous = await pending();
  expect(previous.captainId).toBe(captain.account.id);
  await env.DB.prepare(
    "INSERT INTO team_members(team_id, user_id, role) VALUES (?, ?, 'member')",
  )
    .bind(team.id, member.account.id)
    .run();
  const offered = await request(
    `/teams/${team.id}/handover`,
    "POST",
    { nomineeId: member.account.id },
    captain,
  );
  const { offer } = await offered.json<{ offer: { id: string } }>();
  expect(
    (
      await request(
        `/me/team-handovers/${offer.id}/accept`,
        "POST",
        undefined,
        member,
      )
    ).status,
  ).toBe(200);

  expect((await decision("approve", submission)).status).toBe(400);
  for (const action of ["approve", "reject"]) {
    expect(
      (await decision(action, { ...submission, captainId: previous.captainId }))
        .status,
    ).toBe(409);
  }
  expect(
    await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM admin_actions WHERE team_id = ?",
    )
      .bind(team.id)
      .first("n"),
  ).toBe(0);

  await env.DB.prepare("UPDATE users SET banned_at = ? WHERE id = ?")
    .bind(new Date().toISOString(), member.account.id)
    .run();
  const current = await pending();
  expect(current).toMatchObject({
    status: "pending",
    captainId: member.account.id,
    captainUsername: member.account.username,
  });
  expect(
    (await decision("approve", { ...submission, captainId: current.captainId }))
      .status,
  ).toBe(200);
  const visible = await request(`/teams/${team.id}`, "GET", undefined, captain);
  expect(await visible.json()).toMatchObject({
    team: { captainId: null, captainUsername: null },
  });
});

it("hides suspended teams from ordinary viewers and restores approved teams when suspension ends", async () => {
  const captain = await register("StatusCaptain");
  const admin = await register("StatusAdmin");
  const viewer = await register("StatusReader");
  await env.DB.prepare("UPDATE users SET is_admin = 1 WHERE id = ?")
    .bind(admin.account.id)
    .run();
  const submission = { name: "Visibility Squad", tag: "VIS", game: "cs2" };
  const created = await request("/teams", "POST", submission, captain);
  expect(created.status).toBe(201);
  const { team } = (await created.json()) as { team: TeamSummary };
  const approve = await request(
    `/admin/teams/${team.id}/approve`,
    "POST",
    { ...submission, captainId: team.captainId },
    admin,
  );
  expect(approve.status).toBe(200);
  const profile = `/teams/${team.id}`;
  const setStatus = async (status: TeamSummary["moderationStatus"]) => {
    const listing = await request("/admin/teams", "GET", undefined, admin);
    const [reviewed] = (await listing.json<ModeratedTeamsResponse>()).teams;
    const response = await request(
      `/admin${profile}/status`,
      "POST",
      {
        status,
        expectedStatus: reviewed.status,
        expectedRevision: reviewed.statusRevision,
        reason: "Synthetic moderation decision",
      },
      admin,
    );
    expect(response.status).toBe(200);
  };
  const listed = async (path: string, reader = viewer) => {
    const response = await request(path, "GET", undefined, reader);
    expect(response.status).toBe(200);
    return ((await response.json()) as TeamsResponse).teams;
  };
  await setStatus("review");
  expect(await listed("/search?q=visibility")).toMatchObject([
    { id: team.id, moderationStatus: "review" },
  ]);
  expect((await request(profile, "GET", undefined, viewer)).status).toBe(200);
  await setStatus("suspended");
  expect(await listed("/search?q=visibility")).toEqual([]);
  expect(await listed("/teams?q=visibility")).toEqual([]);
  expect(await listed("/teams?q=visibility", captain)).toMatchObject([
    { id: team.id, moderationStatus: "suspended" },
  ]);
  for (const path of [profile, `${profile}/moderation`]) {
    expect((await request(path, "GET", undefined, viewer)).status).toBe(404);
    for (const reader of [captain, admin]) {
      const response = await request(path, "GET", undefined, reader);
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject(
        path === profile
          ? { team: { moderationStatus: "suspended" } }
          : { status: "suspended" },
      );
    }
  }
  await setStatus("active");
  for (const path of ["/teams?q=visibility", "/search?q=visibility"]) {
    expect(await listed(path)).toMatchObject([
      { id: team.id, moderationStatus: "active" },
    ]);
  }
  expect((await request(profile, "GET", undefined, viewer)).status).toBe(200);
});

it("records only committed decisions and pages through names and tags as reviewed", async () => {
  const captain = await register("AuditCaptain");
  const admin = await register("AuditModerator");
  await env.DB.prepare("UPDATE users SET is_admin = 1 WHERE id = ?")
    .bind(admin.account.id)
    .run();
  const first = { name: "Original Team", tag: "OLD", game: "cs2" };
  const edited = { name: "Revised Team", tag: "NEW", game: "cs2" };
  const created = await request("/teams", "POST", first, captain);
  expect(created.status).toBe(201);
  const { team } = (await created.json()) as { team: TeamSummary };
  const moderate = (decision: string, snapshot: typeof first) =>
    request(
      `/admin/teams/${team.id}/${decision}`,
      "POST",
      { ...snapshot, captainId: team.captainId },
      admin,
    );
  const history = async (cursor = "") => {
    const response = await request(
      `/admin/actions${cursor}`,
      "GET",
      undefined,
      admin,
    );
    expect(response.status).toBe(200);
    return ((await response.json()) as { actions: AdminAction[] }).actions;
  };

  await env.DB.prepare(
    `CREATE TRIGGER reject_team_audit BEFORE INSERT ON admin_actions
     BEGIN SELECT RAISE(ABORT, 'Synthetic audit failure'); END`,
  ).run();
  expect((await moderate("reject", first)).status).toBe(500);
  expect(
    await env.DB.prepare("SELECT status FROM teams WHERE id = ?")
      .bind(team.id)
      .first("status"),
  ).toBe("pending");
  expect(await history()).toEqual([]);
  await env.DB.prepare("DROP TRIGGER reject_team_audit").run();

  expect((await moderate("reject", first)).status).toBe(200);
  expect(
    (await request(`/teams/${team.id}/resubmit`, "POST", edited, captain))
      .status,
  ).toBe(200);
  expect((await moderate("approve", first)).status).toBe(409);
  expect((await moderate("approve", edited)).status).toBe(200);
  expect((await moderate("approve", edited)).status).toBe(409);
  const actions = await history();
  expect(actions).toHaveLength(2);
  expect(actions[0]).toMatchObject({
    actorUsername: admin.account.username,
    action: "approve_team",
    team: { id: team.id, name: edited.name, tag: edited.tag },
    targetUsername: null,
    reason: null,
    createdAt: expect.stringMatching(/^\d{4}-.*Z$/),
  });
  expect(actions[1]).toMatchObject({
    actorUsername: admin.account.username,
    action: "reject_team",
    team: { id: team.id, name: first.name, tag: first.tag },
    targetUsername: null,
    reason: null,
    createdAt: expect.stringMatching(/^\d{4}-.*Z$/),
  });
  expect(await history(`?cursor=${actions[0].id}`)).toEqual([actions[1]]);
  expect(
    (await request("/admin/actions", "GET", undefined, captain)).status,
  ).toBe(403);
});

it("accepts an omitted icon and rejects malformed snapshots and external URLs", async () => {
  const captain = await register("CaptainIcons");
  const values = { name: "Team Icon", tag: "ICON" };
  for (const extra of [
    { game: "unrecognized" },
    { iconPixels: "short" },
    { iconPixels: "!".repeat(5464) },
    { iconUrl: "https://example.com/icon.png" },
  ]) {
    expect(
      (await request("/teams", "POST", { ...values, ...extra }, captain))
        .status,
    ).toBe(400);
  }
  expect((await request("/teams", "POST", values, captain)).status).toBe(201);
  expect(
    (await request("/teams?game=unrecognized", "GET", undefined, captain))
      .status,
  ).toBe(400);
});

it("keeps historical team games unknown and preserves a recorded game on legacy resubmission", async () => {
  await reset();
  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS.slice(0, 11));
  const captainId = await legacyPlayer("LegacyCaptain");
  const id = crypto.randomUUID();
  await env.DB.prepare(
    "INSERT INTO teams (id, name, name_key, tag, tag_key, captain_id, status) VALUES (?, 'Legacy Team', 'legacy team', 'LEG', 'leg', ?, 'approved')",
  )
    .bind(id, captainId)
    .run();
  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS.slice(11));
  const captain = await login("LegacyCaptain");
  const response = await request(`/teams/${id}`, "GET", undefined, captain);
  expect(response.status).toBe(200);
  expect(
    ((await response.json()) as { team: TeamDetails }).team.game,
  ).toBeNull();
  const filtered = await request("/teams?game=cs2", "GET", undefined, captain);
  expect(((await filtered.json()) as TeamsResponse).teams).toEqual([]);
  await env.DB.prepare(
    "UPDATE teams SET status = 'rejected', game = 'valorant' WHERE id = ?",
  )
    .bind(id)
    .run();
  const resubmitted = await request(
    `/teams/${id}/resubmit`,
    "POST",
    { name: "Legacy Team", tag: "LEG" },
    captain,
  );
  expect(resubmitted.status).toBe(200);
  expect(((await resubmitted.json()) as { team: TeamSummary }).team.game).toBe(
    "valorant",
  );
});
