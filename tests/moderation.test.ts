import { describe, expect, it } from "vitest";
import { env } from "cloudflare:workers";
import type { TeamSummary } from "../shared/contracts";
import type {
  BannedUsersResponse,
  ModeratedTeamsResponse,
  ModerationLogResponse,
  TeamAlertsResponse,
  TeamStatusResponse,
} from "../shared/moderation";
import { register, request, type Client } from "./client";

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
      { status: "review", reason: "Checking the roster" },
      withoutCsrf,
    );
    expect(response.status).toBe(403);
    expect((await listTeams(staff))[0].status).toBe("active");
  });

  it("lets players read only the public status of a team", async () => {
    const captain = await register("CaptainTwo");
    const team = await createTeam(captain, "Public Status", "PUB");
    const response = await request(`/teams/${team.id}/moderation`);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: "active" });
    expect((await request("/teams/not-an-id/moderation")).status).toBe(404);
  });
});

describe("team status", () => {
  it("marks a team under review, suspends it and restores it with an audit trail", async () => {
    const staff = await admin("StaffTwo");
    const captain = await register("CaptainThree");
    const team = await createTeam(captain, "Status Squad", "STA");
    for (const [status, action] of [
      ["review", "review"],
      ["suspended", "suspend"],
      ["active", "restore"],
    ] as const) {
      const response = await request(
        `/admin/teams/${team.id}/status`,
        "POST",
        { status, reason: `Moving the team to ${status}` },
        staff,
      );
      expect(response.status).toBe(200);
      const [listed] = await listTeams(staff);
      expect(listed.status).toBe(status);
      const publicStatus = await request(`/teams/${team.id}/moderation`);
      expect(((await publicStatus.json()) as TeamStatusResponse).status).toBe(
        status,
      );
      const log = (await (
        await request("/admin/moderation/log", "GET", undefined, staff)
      ).json()) as ModerationLogResponse;
      expect(log.entries[0]).toMatchObject({
        action,
        teamName: "Status Squad",
        actorUsername: "StaffTwo",
      });
    }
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
      { status: "review", reason: "Needs a closer look" },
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
      { status: "review", reason: "Does not exist" },
      staff,
    );
    expect(missing.status).toBe(404);
    const short = await request(
      `/admin/teams/${flagged.id}/status`,
      "POST",
      { status: "review", reason: "x" },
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

  it("deletes a team immediately together with its roster and alerts", async () => {
    const staff = await admin("StaffFive");
    const captain = await register("CaptainEight");
    const team = await createTeam(captain, "Doomed Squad", "DMD");
    await request(`/admin/teams/${team.id}/alerts`, "POST", alertBody, staff);
    const response = await request(
      `/admin/teams/${team.id}/delete`,
      "POST",
      { reason: "Repeated rule violations" },
      staff,
    );
    expect(response.status).toBe(200);
    expect(await listTeams(staff)).toEqual([]);
    expect((await request(`/teams/${team.id}`)).status).toBe(404);
    const members = await env.DB.prepare(
      "SELECT COUNT(*) AS total FROM team_members WHERE team_id = ?",
    )
      .bind(team.id)
      .first<{ total: number }>();
    expect(members!.total).toBe(0);
    const log = (await (
      await request("/admin/moderation/log", "GET", undefined, staff)
    ).json()) as ModerationLogResponse;
    expect(log.entries[0]).toMatchObject({
      action: "delete",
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
