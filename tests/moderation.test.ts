import { applyD1Migrations, reset } from "cloudflare:test";
import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { env } from "cloudflare:workers";
import type {
  AdminAction,
  TeamDetails,
  TeamSummary,
} from "../shared/contracts";
import type {
  BannedUsersResponse,
  ModeratedTeamsResponse,
  ModeratedTeam,
  ModerationLogResponse,
  TeamAlertsResponse,
  TeamAlertHistoryResponse,
  TeamStatusResponse,
} from "../shared/moderation";
import { sessionMiddleware, type AppEnv } from "../worker/core";
import { moderationRouter } from "../worker/moderation";
import {
  legacyPlayer,
  login,
  origin,
  register,
  request,
  type Client,
} from "./client";

async function admin(username: string) {
  const client = await register(username);
  await env.DB.prepare("UPDATE users SET is_admin = 1 WHERE id = ?")
    .bind(client.account.id)
    .run();
  return client;
}

async function createTeam(captain: Client, name: string, tag: string) {
  const response = await request("/teams", "POST", { name, tag }, captain);
  expect(response.status).toBe(201);
  return ((await response.json()) as { team: TeamSummary }).team;
}

async function approveTeam(staff: Client, team: TeamSummary) {
  const { id, name, tag, game, iconPixels, captainId } = team;
  const response = await request(
    `/admin/teams/${id}/approve`,
    "POST",
    { name, tag, game, iconPixels, captainId },
    staff,
  );
  expect(response.status).toBe(200);
}

async function listTeams(client: Client, query = "") {
  const response = await request(
    `/admin/teams${query}`,
    "GET",
    undefined,
    client,
  );
  expect(response.status).toBe(200);
  return ((await response.json()) as ModeratedTeamsResponse).teams;
}

const alertBody = {
  template: "rename",
  message: "Change the team name within 24 hours or the team may be banned.",
  deadlineHours: 24,
};

function postAfterSessionChange(
  path: string,
  client: Client,
  body: object,
  change: D1PreparedStatement,
) {
  const app = new Hono<AppEnv>();
  app.use("*", sessionMiddleware);
  app.use("*", async (_c, next) => {
    await change.run();
    await next();
  });
  app.route("/", moderationRouter);
  return app.request(
    `${origin}${path}`,
    {
      method: "POST",
      headers: {
        Cookie: client.cookie,
        "X-CSRF-Token": client.csrf,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    },
    env,
  );
}

describe("team moderation access", () => {
  it("rejects anonymous visitors and regular players", async () => {
    const player = await register("RegularPlayer");
    expect((await request("/admin/teams")).status).toBe(401);
    expect(
      (await request("/admin/teams", "GET", undefined, player)).status,
    ).toBe(403);
    expect(
      (await request("/admin/bans", "GET", undefined, player)).status,
    ).toBe(403);
    expect(
      (await request("/admin/moderation/log", "GET", undefined, player)).status,
    ).toBe(403);
  });

  it("requires the CSRF token for every write", async () => {
    const staff = await admin("StaffOne");
    const captain = await register("CaptainOne");
    const team = await createTeam(captain, "Guarded Squad", "GRD");
    const withoutCsrf = { ...staff, csrf: "" };
    const response = await request(
      `/admin/teams/${team.id}/status`,
      "POST",
      {
        status: "review",
        expectedStatus: "active",
        expectedRevision: 0,
        reason: "Checking the roster",
      },
      withoutCsrf,
    );
    expect(response.status).toBe(403);
    expect((await listTeams(staff))[0].status).toBe("active");
  });

  it("preserves the team and its audit log after administrator demotion", async () => {
    const formerAdmin = await admin("FormerModerator");
    const captain = await register("CaptainRevocation");
    const team = await createTeam(captain, "Revocation Squad", "REV");
    const response = await postAfterSessionChange(
      `/admin/teams/${team.id}/delete`,
      formerAdmin,
      { reason: "Synthetic moderation decision" },
      env.DB.prepare("UPDATE users SET is_admin = 0 WHERE id = ?").bind(
        formerAdmin.account.id,
      ),
    );
    expect(response.status).toBe(403);
    expect(
      (await request(`/teams/${team.id}`, "GET", undefined, captain)).status,
    ).toBe(200);
    expect(
      await env.DB.prepare("SELECT id FROM moderation_log WHERE team_id = ?")
        .bind(team.id)
        .first(),
    ).toBeNull();
  });

  it("enforces team visibility when reading moderation status", async () => {
    const captain = await register("CaptainTwo");
    const player = await register("StatusViewer");
    const staff = await admin("StatusModerator");
    const team = await createTeam(captain, "Public Status", "PUB");
    const status = (client?: Client) =>
      request(`/teams/${team.id}/moderation`, "GET", undefined, client);
    expect((await status()).status).toBe(401);
    expect((await status(player)).status).toBe(404);
    expect((await status(captain)).status).toBe(200);
    expect((await status(staff)).status).toBe(200);
    await approveTeam(staff, team);
    const response = await status(player);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: "active" });
    expect(
      (await request("/teams/not-an-id/moderation", "GET", undefined, player))
        .status,
    ).toBe(404);
  });
});

describe("team status", () => {
  it("only lets current administrators set supported suspension durations", async () => {
    const staff = await admin("SuspensionModerator");
    const captain = await register("SuspensionCaptain");
    const team = await createTeam(captain, "Suspension Squad", "SSQ");
    const path = `/admin/teams/${team.id}/status`;
    const decision = {
      expectedStatus: "active",
      expectedRevision: 0,
      status: "suspended",
      durationHours: 24,
      reason: "Synthetic suspension",
    };
    expect((await request(path, "POST", decision, captain)).status).toBe(403);
    for (const invalid of [
      { durationHours: 0 },
      { durationHours: 2 },
      { durationHours: "24" },
      { durationHours: null },
      { status: "review" },
      { status: "active" },
    ]) {
      expect(
        (await request(path, "POST", { ...decision, ...invalid }, staff))
          .status,
      ).toBe(400);
    }
    const revoked = await postAfterSessionChange(
      path,
      staff,
      decision,
      env.DB.prepare("UPDATE users SET is_admin = 0 WHERE id = ?").bind(
        staff.account.id,
      ),
    );
    expect(revoked.status).toBe(403);
    expect(
      await env.DB.prepare("SELECT team_id FROM team_moderation").first(),
    ).toBeNull();
    expect(
      await env.DB.prepare("SELECT id FROM moderation_log").first(),
    ).toBeNull();
  });

  it("ends a timed suspension without a cleanup job and rejects stale decisions", async () => {
    const staff = await admin("TimedModerator");
    const captain = await register("TimedCaptain");
    const viewer = await register("TimedViewer");
    const team = await createTeam(captain, "Timed Squad", "TIM");
    await approveTeam(staff, team);
    const read = async <T = unknown>(path: string, client = staff) => {
      const response = await request(path, "GET", undefined, client);
      expect(response.status).toBe(200);
      return response.json<T>();
    };
    const log = async () =>
      (await read<ModerationLogResponse>("/admin/moderation/log")).entries;
    const decide = async (
      reviewed: ModeratedTeam,
      status: ModeratedTeam["status"],
      durationHours?: number,
    ) => {
      const response = await request(
        `/admin/teams/${team.id}/status`,
        "POST",
        {
          expectedStatus: reviewed.status,
          expectedRevision: reviewed.statusRevision,
          status,
          durationHours,
          reason: "Synthetic decision",
        },
        staff,
      );
      return response.status;
    };
    const [original] = await listTeams(staff);
    expect(await decide(original, "suspended", 1)).toBe(200);
    const [suspended] = await listTeams(staff, "?status=suspended");
    const [entry] = await log();
    expect(entry).toMatchObject({
      id: suspended.statusRevision,
      action: "suspend",
      expiresAt: suspended.suspendedUntil,
    });
    expect(Date.parse(entry.expiresAt!) - Date.parse(entry.createdAt)).toBe(
      3600000,
    );
    expect(await read("/admin/overview")).toMatchObject({
      activeTeams: 0,
      restrictedTeams: 1,
    });
    const profile = `/teams/${team.id}`;
    expect((await request(profile, "GET", undefined, viewer)).status).toBe(404);
    const adminView = await read<{ team: TeamDetails }>(profile);
    expect(adminView.team.suspendedUntil).toBe(suspended.suspendedUntil);
    expect(adminView.team.adminModeration).toEqual({
      statusRevision: suspended.statusRevision,
      openAlerts: suspended.openAlerts,
    });
    const captainView = await read(profile, captain);
    expect(captainView).toMatchObject({
      team: { suspendedUntil: suspended.suspendedUntil },
    });
    expect(captainView).not.toHaveProperty("team.adminModeration");
    const memberships = `/players/${captain.account.id}/teams`;
    const directories = ["/search?q=timed", "/teams?q=timed", memberships];
    for (const path of directories) {
      expect(await read(path, viewer)).toMatchObject({
        teams: [],
      });
    }
    await env.DB.prepare(
      `UPDATE team_moderation SET updated_at = '2020-01-01T00:00:00.000Z',
         suspended_until = '2020-01-01T01:00:00.000Z' WHERE team_id = ?`,
    )
      .bind(team.id)
      .run();
    expect(await listTeams(staff, "?status=suspended")).toEqual([]);
    const [active] = await listTeams(staff, "?status=active");
    expect(active).toMatchObject({
      status: "active",
      statusRevision: suspended.statusRevision,
      statusReason: null,
      suspendedUntil: null,
    });
    expect(await read("/admin/overview")).toMatchObject({
      activeTeams: 1,
      restrictedTeams: 0,
    });
    expect(await read(profile, viewer)).toMatchObject({
      team: { moderationStatus: "active" },
    });
    expect(await read(profile, captain)).not.toHaveProperty(
      "team.suspendedUntil",
    );
    expect(await read(`${profile}/moderation`, viewer)).toEqual({
      status: "active",
    });
    for (const path of directories) {
      expect(await read(path, viewer)).toMatchObject({
        teams: [{ id: team.id }],
      });
    }
    expect(await decide(suspended, "active")).toBe(409);
    expect(await decide(suspended, "review")).toBe(409);
    expect(await decide(active, "active")).toBe(409);
    expect(await decide(original, "suspended", 24)).toBe(409);
    expect(await decide(active, "suspended")).toBe(200);
    const [indefinite] = await listTeams(staff, "?status=suspended");
    expect(indefinite.statusRevision).toBeGreaterThan(suspended.statusRevision);
    expect(indefinite.suspendedUntil).toBeNull();
    expect((await request(profile, "GET", undefined, viewer)).status).toBe(404);
    expect(await log()).toMatchObject([
      { action: "suspend", expiresAt: null },
      entry,
    ]);
  });

  it("marks a team under review, suspends it and restores it with an audit trail", async () => {
    const staff = await admin("StaffTwo");
    const captain = await register("CaptainThree");
    const team = await createTeam(captain, "Status Squad", "STA");
    let expectedRevision = 0;
    for (const [expectedStatus, status, action] of [
      ["active", "review", "review"],
      ["review", "suspended", "suspend"],
      ["suspended", "active", "restore"],
    ] as const) {
      const response = await request(
        `/admin/teams/${team.id}/status`,
        "POST",
        {
          expectedStatus,
          expectedRevision,
          status,
          reason: `Moving the team to ${status}`,
        },
        staff,
      );
      expect(response.status).toBe(200);
      const [listed] = await listTeams(staff);
      expect(listed.status).toBe(status);
      expect(listed.statusRevision).toBeGreaterThan(expectedRevision);
      const captainStatus = await request(
        `/teams/${team.id}/moderation`,
        "GET",
        undefined,
        captain,
      );
      expect(((await captainStatus.json()) as TeamStatusResponse).status).toBe(
        status,
      );
      const log = (await (
        await request("/admin/moderation/log", "GET", undefined, staff)
      ).json()) as ModerationLogResponse;
      expect(log.entries[0]).toMatchObject({
        action,
        teamName: "Status Squad",
        actorUsername: "StaffTwo",
        teamExists: true,
      });
      if (status === "suspended") {
        const staleDecision = await request(
          `/admin/teams/${team.id}/status`,
          "POST",
          {
            expectedStatus: "review",
            expectedRevision,
            status: "active",
            reason: "Clearing the completed review",
          },
          staff,
        );
        expect(staleDecision.status).toBe(409);
        expect((await listTeams(staff))[0].status).toBe("suspended");
      }
      expectedRevision = listed.statusRevision;
    }
  });

  it("keeps earlier decisions stale when a team returns to the same status", async () => {
    const staff = await admin("RevisionModerator");
    const captain = await register("RevisionCaptain");
    const team = await createTeam(captain, "Revision Team", "RVN");
    const read = async () => (await listTeams(staff))[0];
    const decide = (
      reviewed: ModeratedTeam,
      status: ModeratedTeam["status"],
      reason: string,
    ) =>
      request(
        `/admin/teams/${team.id}/status`,
        "POST",
        {
          expectedStatus: reviewed.status,
          expectedRevision: reviewed.statusRevision,
          status,
          reason,
        },
        staff,
      );
    const original = await read();
    expect(original.statusRevision).toBe(0);
    expect((await decide(original, "review", "Review team name")).status).toBe(
      200,
    );
    const firstReview = await read();
    expect(
      (await decide(firstReview, "active", "Name review complete")).status,
    ).toBe(200);
    const restored = await read();
    expect(restored.status).toBe(original.status);
    expect(
      (await decide(original, "suspended", "Previous name decision")).status,
    ).toBe(409);
    expect((await decide(restored, "review", "Review the roster")).status).toBe(
      200,
    );
    const secondReview = await read();
    expect(secondReview.status).toBe(firstReview.status);
    expect(
      (await decide(firstReview, "active", "Clear original review")).status,
    ).toBe(409);
    expect(await read()).toMatchObject({
      status: "review",
      statusRevision: secondReview.statusRevision,
      statusReason: "Review the roster",
    });
    const log = await (
      await request("/admin/moderation/log", "GET", undefined, staff)
    ).json<ModerationLogResponse>();
    expect(log.entries).toHaveLength(3);
  });

  it("filters by status and search text and rejects invalid input", async () => {
    const staff = await admin("StaffThree");
    const captain = await register("CaptainFour");
    const flagged = await createTeam(captain, "Flagged Squad", "FLG");
    const other = await register("CaptainFive");
    await createTeam(other, "Quiet Squad", "QUI");
    await request(
      `/admin/teams/${flagged.id}/status`,
      "POST",
      {
        status: "review",
        expectedStatus: "active",
        expectedRevision: 0,
        reason: "Needs a closer look",
      },
      staff,
    );
    const review = await listTeams(staff, "?status=review");
    expect(review.map((team) => team.name)).toEqual(["Flagged Squad"]);
    expect(
      (await listTeams(staff, "?q=quiet")).map((team) => team.tag),
    ).toEqual(["QUI"]);
    expect(
      (await request("/admin/teams?status=banana", "GET", undefined, staff))
        .status,
    ).toBe(400);
    const missing = await request(
      `/admin/teams/${crypto.randomUUID()}/status`,
      "POST",
      {
        status: "review",
        expectedStatus: "active",
        expectedRevision: 0,
        reason: "Does not exist",
      },
      staff,
    );
    expect(missing.status).toBe(404);
    const short = await request(
      `/admin/teams/${flagged.id}/status`,
      "POST",
      {
        status: "review",
        expectedStatus: "active",
        expectedRevision: 0,
        reason: "x",
      },
      staff,
    );
    expect(short.status).toBe(400);
  });
});

describe("team editing and deletion", () => {
  it("renames a team, keeps names unique and logs the change", async () => {
    const staff = await admin("StaffFour");
    const captain = await register("CaptainSix");
    const team = await createTeam(captain, "Old Name", "OLD");
    const other = await register("CaptainSeven");
    await createTeam(other, "Taken Name", "TKN");
    const clash = await request(
      `/admin/teams/${team.id}`,
      "PATCH",
      { name: "taken name", reason: "Trying a taken name" },
      staff,
    );
    expect(clash.status).toBe(409);
    const edit = await request(
      `/admin/teams/${team.id}`,
      "PATCH",
      { name: "Fresh Name", tag: "frs", reason: "Offensive name reported" },
      staff,
    );
    expect(edit.status).toBe(200);
    const listed = (await listTeams(staff, "?q=fresh"))[0];
    expect(listed).toMatchObject({ name: "Fresh Name", tag: "FRS" });
    const empty = await request(
      `/admin/teams/${team.id}`,
      "PATCH",
      { reason: "Nothing to change" },
      staff,
    );
    expect(empty.status).toBe(400);
  });

  it("deletes an existing approved team and preserves its approval history after migration", async () => {
    const migrationIndex = env.TEST_MIGRATIONS.findIndex(({ name }) =>
      name.endsWith("_team_moderation.sql"),
    );
    expect(migrationIndex).toBeGreaterThan(0);
    await reset();
    await applyD1Migrations(
      env.DB,
      env.TEST_MIGRATIONS.slice(0, migrationIndex),
    );
    const staffId = await legacyPlayer("StaffFive");
    const captainId = await legacyPlayer("CaptainEight");
    const team = { id: crypto.randomUUID(), name: "Doomed Squad", tag: "DMD" };
    await env.DB.batch([
      env.DB.prepare("UPDATE users SET is_admin = 1 WHERE id = ?").bind(
        staffId,
      ),
      env.DB.prepare(
        `INSERT INTO teams (id, name, name_key, tag, tag_key, captain_id, status)
         VALUES (?, ?, lower(?), ?, lower(?), ?, 'approved')`,
      ).bind(team.id, team.name, team.name, team.tag, team.tag, captainId),
      env.DB.prepare(
        "INSERT INTO team_members (team_id, user_id, role) VALUES (?, ?, 'captain')",
      ).bind(team.id, captainId),
      env.DB.prepare(
        `INSERT INTO admin_actions (actor_id, team_id, team_name, team_tag, action)
         VALUES (?, ?, ?, ?, 'approve_team')`,
      ).bind(staffId, team.id, team.name, team.tag),
    ]);
    await applyD1Migrations(env.DB, env.TEST_MIGRATIONS.slice(migrationIndex));
    const staff = await login("StaffFive");
    const captain = await login("CaptainEight");
    const alert = await request(
      `/admin/teams/${team.id}/alerts`,
      "POST",
      alertBody,
      staff,
    );
    expect(alert.status).toBe(201);
    const response = await request(
      `/admin/teams/${team.id}/delete`,
      "POST",
      { reason: "Repeated rule violations" },
      staff,
    );
    expect(response.status).toBe(200);
    expect(await listTeams(staff)).toEqual([]);
    expect(
      (await request(`/teams/${team.id}`, "GET", undefined, captain)).status,
    ).toBe(404);
    const related = await env.DB.prepare(
      `SELECT (SELECT COUNT(*) FROM team_members WHERE team_id = ?1) AS members,
              (SELECT COUNT(*) FROM team_alerts WHERE team_id = ?1) AS alerts`,
    )
      .bind(team.id)
      .first();
    expect(related).toEqual({ members: 0, alerts: 0 });
    const history = await request("/admin/actions", "GET", undefined, staff);
    expect(history.status).toBe(200);
    const { actions } = (await history.json()) as { actions: AdminAction[] };
    expect(actions).toMatchObject([
      {
        actorUsername: staff.account.username,
        action: "approve_team",
        team: { id: team.id, name: team.name, tag: team.tag, exists: false },
      },
    ]);
    const log = (await (
      await request("/admin/moderation/log", "GET", undefined, staff)
    ).json()) as ModerationLogResponse;
    expect(log.entries[0]).toMatchObject({
      action: "delete",
      teamId: team.id,
      teamExists: false,
      teamName: "Doomed Squad",
    });
    const again = await request(
      `/admin/teams/${team.id}/delete`,
      "POST",
      { reason: "Repeated rule violations" },
      staff,
    );
    expect(again.status).toBe(404);
  });
});

describe("captain alerts", () => {
  it("pages through team alert history without skipping alerts that share a timestamp", async () => {
    const captain = await register("HistoryCaptain");
    const staff = await admin("HistoryStaff");
    const team = await createTeam(captain, "Alert History", "HST");
    await env.DB.prepare(
      `WITH RECURSIVE seq(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM seq WHERE n < 51)
       INSERT INTO team_alerts(id, team_id, sender_id, template, message, deadline_at, created_at)
       SELECT printf('00000000-0000-4000-8000-%012d', n), ?1, ?2, 'custom', 'Synthetic alert',
         '2026-02-02T00:00:00.000Z', '2026-02-01T00:00:00.000Z' FROM seq`,
    )
      .bind(team.id, staff.account.id)
      .run();
    const ids: string[] = [];
    let cursor: string | null = null;
    do {
      const path = `/admin/teams/${team.id}/alerts`;
      const response = await request(
        cursor ? `${path}?cursor=${encodeURIComponent(cursor)}` : path,
        "GET",
        undefined,
        staff,
      );
      expect(response.status).toBe(200);
      const page = (await response.json()) as TeamAlertHistoryResponse;
      ids.push(...page.alerts.map((alert) => alert.id));
      expect(ids.length).toBeLessThanOrEqual(51);
      cursor = page.nextCursor;
    } while (cursor);
    expect(ids).toHaveLength(51);
    expect(new Set(ids).size).toBe(51);
  });

  it("syncs only changed pending alerts for the captain and skips acknowledged history", async () => {
    const captain = await register("QueueCaptain");
    const stranger = await register("QueueViewer");
    const staff = await admin("QueueStaff");
    const sync = async (client: Client, known = "") => {
      const response = await request(
        `/sync?teamAlert=${known}`,
        "GET",
        undefined,
        client,
      );
      expect(response.status).toBe(200);
      return (await response.json()) as {
        teamAlerts?: TeamAlertsResponse["alerts"];
      };
    };
    expect((await sync(captain)).teamAlerts).toBeUndefined();
    const team = await createTeam(captain, "Alert Queue", "QUE");
    await env.DB.prepare(
      `WITH RECURSIVE seq(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM seq WHERE n < 23)
       INSERT INTO team_alerts(id, team_id, sender_id, template, message, deadline_at, created_at, acknowledged_at)
       SELECT printf('00000000-0000-4000-8000-%012d', n), ?1, ?2, 'custom', 'Synthetic alert',
         '2026-02-01', printf('2026-01-%02d', n), CASE WHEN n > 2 THEN '2026-01-24' END FROM seq`,
    )
      .bind(team.id, staff.account.id)
      .run();
    const listed = await request("/me/team-alerts", "GET", undefined, captain);
    const { alerts } = (await listed.json()) as TeamAlertsResponse;
    expect(alerts).toHaveLength(2);
    const [newest, oldest] = alerts;
    expect((await sync(stranger)).teamAlerts).toBeUndefined();
    expect((await sync(stranger, newest.id)).teamAlerts).toEqual([]);
    expect((await sync(captain)).teamAlerts).toEqual(alerts);
    expect((await sync(captain, newest.id)).teamAlerts).toBeUndefined();
    expect(
      (
        await request(
          `/team-alerts/${newest.id}/acknowledge`,
          "POST",
          {},
          captain,
        )
      ).status,
    ).toBe(200);
    expect((await sync(captain, newest.id)).teamAlerts).toEqual([oldest]);
    expect(
      (
        await request(
          `/team-alerts/${oldest.id}/acknowledge`,
          "POST",
          {},
          captain,
        )
      ).status,
    ).toBe(200);
    expect((await sync(captain, oldest.id)).teamAlerts).toEqual([]);
  });

  it("delivers an alert to the captain who can acknowledge it once", async () => {
    const staff = await admin("StaffSix");
    const captain = await register("CaptainNine");
    const stranger = await register("StrangerOne");
    const team = await createTeam(captain, "Warned Squad", "WRN");
    const sent = await request(
      `/admin/teams/${team.id}/alerts`,
      "POST",
      alertBody,
      staff,
    );
    expect(sent.status).toBe(201);
    const strangerAlerts = (await (
      await request("/me/team-alerts", "GET", undefined, stranger)
    ).json()) as TeamAlertsResponse;
    expect(strangerAlerts.alerts).toEqual([]);
    const mine = (await (
      await request("/me/team-alerts", "GET", undefined, captain)
    ).json()) as TeamAlertsResponse;
    expect(mine.alerts).toHaveLength(1);
    const [alert] = mine.alerts;
    expect(alert).toMatchObject({
      teamName: "Warned Squad",
      template: "rename",
      acknowledgedAt: null,
      senderUsername: "StaffSix",
    });
    expect(Date.parse(alert.deadlineAt) - Date.parse(alert.createdAt)).toBe(
      24 * 3600000,
    );
    expect((await listTeams(staff))[0].openAlerts).toBe(1);
    const denied = await request(
      `/team-alerts/${alert.id}/acknowledge`,
      "POST",
      {},
      stranger,
    );
    expect(denied.status).toBe(404);
    const acknowledged = await request(
      `/team-alerts/${alert.id}/acknowledge`,
      "POST",
      {},
      captain,
    );
    expect(acknowledged.status).toBe(200);
    const twice = await request(
      `/team-alerts/${alert.id}/acknowledge`,
      "POST",
      {},
      captain,
    );
    expect(twice.status).toBe(404);
    expect((await listTeams(staff))[0].openAlerts).toBe(0);
    const history = (await (
      await request(`/admin/teams/${team.id}/alerts`, "GET", undefined, staff)
    ).json()) as TeamAlertsResponse;
    expect(history.alerts[0].acknowledgedAt).not.toBeNull();
  });

  it("validates the template, message and deadline", async () => {
    const staff = await admin("StaffSeven");
    const captain = await register("CaptainTen");
    const team = await createTeam(captain, "Strict Squad", "STR");
    for (const body of [
      { ...alertBody, template: "unknown" },
      { ...alertBody, message: "short" },
      { ...alertBody, deadlineHours: 5 },
      { ...alertBody, extra: true },
    ]) {
      const response = await request(
        `/admin/teams/${team.id}/alerts`,
        "POST",
        body,
        staff,
      );
      expect(response.status).toBe(400);
    }
    const missing = await request(
      `/admin/teams/${crypto.randomUUID()}/alerts`,
      "POST",
      alertBody,
      staff,
    );
    expect(missing.status).toBe(404);
  });

  it("keeps an alert pending if the captain's session ends before acknowledgement", async () => {
    const staff = await admin("AlertModerator");
    const captain = await register("AlertCaptain");
    const team = await createTeam(captain, "Alert Squad", "ALT");
    const sent = await request(
      `/admin/teams/${team.id}/alerts`,
      "POST",
      alertBody,
      staff,
    );
    expect(sent.status).toBe(201);
    const list = await request("/me/team-alerts", "GET", undefined, captain);
    const {
      alerts: [alert],
    } = (await list.json()) as TeamAlertsResponse;
    const response = await postAfterSessionChange(
      `/team-alerts/${alert.id}/acknowledge`,
      captain,
      {},
      env.DB.prepare("DELETE FROM sessions WHERE user_id = ?").bind(
        captain.account.id,
      ),
    );
    expect(response.status).toBe(404);
    expect((await listTeams(staff))[0].openAlerts).toBe(1);
  });
});

describe("ban overview", () => {
  it("lists banned accounts with their reasons", async () => {
    const staff = await admin("StaffEight");
    const player = await register("BannedPlayer");
    const ban = await request(
      `/admin/users/${player.account.id}/ban`,
      "POST",
      { reason: "Harassment in chat" },
      staff,
    );
    expect(ban.status).toBe(200);
    const bans = (await (
      await request("/admin/bans", "GET", undefined, staff)
    ).json()) as BannedUsersResponse;
    expect(bans.users).toHaveLength(1);
    expect(bans.users[0]).toMatchObject({
      username: "BannedPlayer",
      banReason: "Harassment in chat",
    });
  });
});
