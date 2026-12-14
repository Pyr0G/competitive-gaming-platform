import { env } from "cloudflare:workers";
import { expect, it } from "vitest";
import { password } from "./client";
import {
  admin,
  call,
  captain,
  match,
  openWindow,
  readyLobby,
  registerTeam,
  state,
  statusOf,
  tournament,
} from "./checkin-fixtures";

const checkin = `/tournaments/${tournament}/checkin`;
const close = `/admin${checkin}/close`;
const end = `/admin${checkin}/end`;

it("freezes a full 64-team draw once when two reads encounter the deadline", async () => {
  const staff = await admin("FullDrawAdmin");
  await openWindow(staff, 64);
  const members =
    "WITH RECURSIVE seq(n) AS (SELECT 0 UNION ALL SELECT n+1 FROM seq WHERE n < 319)";
  await env.DB.batch([
    env.DB.prepare(`${members}
      INSERT INTO users (id, username, username_key, email, email_key, password_hash)
      SELECT 'player'||n, 'Player'||n, 'player'||n, n||'@example.com', n||'@example.com', 'synthetic' FROM seq`),
    env.DB.prepare(`${members}
      INSERT INTO teams(id, name, name_key, tag, tag_key, captain_id, game, status)
      SELECT 'club'||(n/5), 'Club '||n, 'club '||n, 'C'||n, 'c'||n, 'player'||n, 'cs2', 'approved'
      FROM seq WHERE n % 5 = 0`),
    env.DB.prepare(`${members}
      INSERT INTO team_members(team_id, user_id, role)
      SELECT 'club'||(n/5), 'player'||n, CASE WHEN n % 5 = 0 THEN 'captain' ELSE 'member' END FROM seq`),
    env.DB.prepare(
      `INSERT INTO tournament_registrations(tournament_id, team_id, status, checked_in_at)
       SELECT ?, id, 'checked_in', '2020-01-01T10:01:00.000Z' FROM teams`,
    ).bind(tournament),
    env.DB.prepare(
      `UPDATE tournament_checkins SET opens_at = '2020-01-01T10:00:00.000Z',
       closes_at = '2020-01-01T10:30:00.000Z' WHERE tournament_id = ?`,
    ).bind(tournament),
  ]);
  const results = await Promise.all([call(checkin), call(checkin)]);
  for (const response of results) {
    expect(response.status).toBe(200);
    expect((await state(response)).registrations).toHaveLength(64);
  }
  expect(
    await env.DB.prepare("SELECT COUNT(*) AS n FROM lineup_players").first("n"),
  ).toBe(320);
});

it("requires a complete eligible roster, a matching game and distinct players", async () => {
  const staff = await admin("EligibilityAdmin");
  const incomplete = await captain(staff, "SmallRoster", "SMR");
  const wrongGame = await captain(staff, "OtherGame", "OGM", "valorant");
  const first = await captain(staff, "FirstClub", "FCL");
  const sharedPlayer = await captain(staff, "SecondClub", "SCL");
  await env.DB.batch([
    env.DB.prepare(
      "DELETE FROM team_members WHERE team_id = ? AND role = 'member'",
    ).bind(incomplete.team.id),
    env.DB.prepare(
      `UPDATE team_members SET user_id = ?
       WHERE rowid = (SELECT rowid FROM team_members WHERE team_id = ? AND role = 'member' LIMIT 1)`,
    ).bind(first.client.account.id, sharedPlayer.team.id),
  ]);
  await openWindow(staff, 4);
  expect((await registerTeam(first)).status).toBe(201);
  for (const team of [incomplete, wrongGame, sharedPlayer]) {
    expect(
      (await state(await call(checkin, team.client))).captainTeams,
    ).toHaveLength(0);
    expect(await (await registerTeam(team)).json()).toEqual({
      error: { code: "TEAM_NOT_ELIGIBLE" },
    });
  }
});

it("locks eligible rosters, freezes confirmed lineups once and releases them on completion", async () => {
  const staff = await admin("FreezeAdmin");
  const team = await captain(staff, "FrozenClub", "FRZ");
  const settings = { slots: 4, format: "round_robin", game: "cs2" };
  const window = await state(
    await call(`/admin${checkin}`, staff, "PUT", settings),
  );
  expect(window.window).toMatchObject({ ...settings, eventStatus: "active" });
  expect(await (await call("/tournaments/checkins")).json()).toEqual({
    tournamentIds: [tournament],
  });
  expect((await registerTeam(team)).status).toBe(201);
  const closeTeam = () =>
    call(`/teams/${team.team.id}/close`, team.client, "POST", {
      name: team.team.name,
      tag: team.team.tag,
    });
  expect((await closeTeam()).status).toBe(409);
  expect((await openWindow(staff, 2)).status).toBe(409);
  expect((await registerTeam(team, "check-in")).status).toBe(200);
  expect((await call(close, staff, "POST")).status).toBe(200);
  expect((await call(close, staff, "POST")).status).toBe(409);
  expect((await openWindow(staff, 4)).status).toBe(409);
  expect((await closeTeam()).status).toBe(409);
  const snapshot = await env.DB.prepare(
    `SELECT name, tag, COUNT(p.user_id) AS players
     FROM lineup_team_snapshots s JOIN lineup_players p USING (event_id, team_id)
     WHERE event_id = ? AND team_id = ? GROUP BY s.name, s.tag`,
  )
    .bind(tournament, team.team.id)
    .first();
  expect(snapshot).toEqual({
    name: team.team.name,
    tag: team.team.tag,
    players: 5,
  });
  expect(
    (await call(end, team.client, "POST", { status: "completed" })).status,
  ).toBe(403);
  const finished = await state(
    await call(end, staff, "POST", { status: "completed" }),
  );
  expect(finished.window?.eventStatus).toBe("completed");
  expect(await (await call("/tournaments/checkins")).json()).toEqual({
    tournamentIds: [],
  });
  expect((await closeTeam()).ok).toBe(true);
});

it("finalizes before late withdrawal and prevents changes to a past window", async () => {
  const staff = await admin("CutoffAdmin");
  const team = await captain(staff, "CutoffClub", "CTF");
  await openWindow(staff, 4);
  await registerTeam(team);
  await registerTeam(team, "check-in");
  await env.DB.prepare(
    `UPDATE tournament_checkins SET opens_at = '2020-01-01T10:00:00.000Z',
       closes_at = '2020-01-01T10:30:00.000Z' WHERE tournament_id = ?`,
  )
    .bind(tournament)
    .run();
  expect((await openWindow(staff, 2)).status).toBe(409);
  expect(
    (
      await call(
        `/tournaments/${tournament}/registrations/${team.team.id}`,
        team.client,
        "DELETE",
      )
    ).ok,
  ).toBe(false);
  expect(
    await env.DB.prepare(
      "SELECT team_id FROM lineup_entries WHERE event_id = ?",
    )
      .bind(tournament)
      .first("team_id"),
  ).toBe(team.team.id);
});

it("respects expired suspensions and rechecks eligibility when promoting a waitlisted team", async () => {
  const staff = await admin("ExpiryAdmin");
  const regular = await captain(staff, "RegularClub", "RGC");
  const suspended = await captain(staff, "SuspendedClub", "SPC");
  const queued = await captain(staff, "QueuedClub", "QQC");
  await openWindow(staff, 2);
  const suspend = env.DB.prepare(
    `INSERT INTO team_moderation(team_id, status, reason, updated_by, suspended_until)
     VALUES (?, 'suspended', 'Synthetic pause', ?, ?)`,
  );
  await suspend
    .bind(queued.team.id, staff.account.id, "2020-01-01T12:00:00.000Z")
    .run();
  for (const team of [regular, suspended, queued]) {
    expect((await registerTeam(team)).status).toBe(201);
    expect((await registerTeam(team, "check-in")).status).toBe(200);
  }
  await suspend.bind(suspended.team.id, staff.account.id, null).run();
  const result = await state(await call(close, staff, "POST"));
  expect(statusOf(result, suspended.team.id)?.status).toBe(
    "disqualified_ineligible",
  );
  expect(statusOf(result, queued.team.id)?.status).toBe("checked_in");
  expect(
    await env.DB.prepare("SELECT count(*) AS n FROM lineup_entries").first("n"),
  ).toBe(2);
  expect(
    await env.DB.prepare(
      "SELECT count(*) AS n FROM active_team_locks WHERE team_id = ?",
    )
      .bind(suspended.team.id)
      .first("n"),
  ).toBe(0);
});

it("requires resolution before completion and permits cancellation to release locks", async () => {
  const { staff, alpha } = await readyLobby();
  expect((await state(await call(checkin))).matchIds).toContain(match);
  expect((await call(end, staff, "POST", { status: "completed" })).status).toBe(
    409,
  );
  expect(
    (
      await call(`/matches/${match}/lobby/dispute`, alpha.client, "POST", {
        reason: "Review required.",
      })
    ).status,
  ).toBe(201);
  expect((await call(end, staff, "POST", { status: "completed" })).status).toBe(
    409,
  );
  expect((await call(end, staff, "POST", { status: "cancelled" })).status).toBe(
    200,
  );
  expect(
    await env.DB.prepare("SELECT count(*) AS n FROM active_team_locks").first(
      "n",
    ),
  ).toBe(0);
  expect((await call(end, staff, "POST", { status: "completed" })).status).toBe(
    409,
  );
});

it("clears every tournament actor reference on soft erasure while keeping results", async () => {
  const { staff, alpha } = await readyLobby();
  const score = { scoreA: 2, scoreB: 1 };
  expect(
    (await call(`/matches/${match}/lobby/report`, alpha.client, "POST", score))
      .status,
  ).toBe(200);
  expect(
    (
      await call(`/matches/${match}/lobby/dispute`, alpha.client, "POST", {
        reason: "Check the recording.",
      })
    ).status,
  ).toBe(201);
  const id = await env.DB.prepare(
    "SELECT id FROM match_disputes WHERE match_id = ?",
  )
    .bind(match)
    .first("id");
  expect(
    (
      await call(`/admin/disputes/${id}/resolve`, staff, "POST", {
        ...score,
        note: "Recording confirmed.",
      })
    ).status,
  ).toBe(200);
  const actors = () =>
    env.DB.prepare(
      `SELECT c.opened_by AS organizer, r.registered_by AS captain, l.created_by AS creator,
       p.reporter_id AS reporter, d.opened_by AS opener, d.resolved_by AS resolver
     FROM tournament_checkins c JOIN tournament_registrations r USING(tournament_id)
     JOIN match_lobbies l USING(tournament_id) JOIN match_reports p ON p.match_id = l.match_id AND p.team_id = r.team_id
     JOIN match_disputes d ON d.match_id = l.match_id WHERE l.match_id = ? AND l.status = 'verified'`,
    )
      .bind(match)
      .first();
  const organizer = staff.account.id;
  const captain = alpha.client.account.id;
  expect(await actors()).toEqual({
    organizer,
    captain,
    creator: organizer,
    reporter: captain,
    opener: captain,
    resolver: organizer,
  });
  for (const user of [alpha.client, staff]) {
    expect(
      (
        await call("/account/privacy/delete", user, "POST", {
          confirm: true,
          currentPassword: password,
        })
      ).status,
    ).toBe(204);
  }
  expect(await actors()).toEqual({
    organizer: null,
    captain: null,
    creator: null,
    reporter: null,
    opener: null,
    resolver: null,
  });
});
