import { expect, it } from "vitest";
import { applyD1Migrations, reset } from "cloudflare:test";
import { env } from "cloudflare:workers";
import type { LineupHistoryPage } from "../shared/lineups";
import { register, request } from "./client";

async function setup(capacity = 2, eventId: string = crypto.randomUUID()) {
  const admin = await register("EventOfficial");
  const captain = await register("EventCaptain");
  const player = await register("EventPlayer");
  await env.DB.prepare("UPDATE users SET is_admin = 1 WHERE id = ?")
    .bind(admin.account.id)
    .run();
  const create = async (tag: string, known: string[]) => {
    const id = crypto.randomUUID();
    const members = Array.from(
      { length: 6 },
      (_, i) => known[i] ?? crypto.randomUUID(),
    );
    await env.DB.batch([
      ...members
        .slice(known.length)
        .map((userId, i) =>
          env.DB.prepare(
            "INSERT INTO users (id, username, username_key, email, email_key, password_hash) VALUES (?1,?2,lower(?2),?3,lower(?3),'synthetic')",
          ).bind(userId, tag + i, tag + i + "@example.com"),
        ),
      env.DB.prepare(
        "INSERT INTO teams (id,name,name_key,tag,tag_key,game,captain_id,status) VALUES (?1,?2,lower(?2),?3,lower(?3),'cs2',?4,'approved')",
      ).bind(id, "Squad " + tag, tag, members[0]),
      ...members.map((userId, i) =>
        env.DB.prepare(
          "INSERT INTO team_members(team_id,user_id,role,position) VALUES (?,?,?,?)",
        ).bind(
          id,
          userId,
          i ? "member" : "captain",
          i < 5 ? "starter" : "substitute",
        ),
      ),
    ]);
    return id;
  };
  const teamId = await create("ONE", [captain.account.id, player.account.id]);
  const opponentId = await create("TWO", []);
  await env.DB.prepare(
    "INSERT INTO lineup_events(id,name,game,capacity) VALUES (?, 'Example Cup', 'cs2', ?)",
  )
    .bind(eventId, capacity)
    .run();
  const enter = (team: string) =>
    env.DB.prepare("INSERT INTO lineup_entries(event_id,team_id) VALUES (?,?)")
      .bind(eventId, team)
      .run();
  const result = (id: string, other = opponentId, bestOf = 3) =>
    env.DB.prepare(
      "INSERT INTO lineup_results(id,event_id,team_id,opponent_id,best_of,score,opponent_score,source) VALUES (?,?,?,?,?,2,1,'Private referee record')",
    ).bind(id, eventId, teamId, other, bestOf);
  const finish = (status = "completed") =>
    env.DB.prepare("UPDATE lineup_events SET status = ? WHERE id = ?")
      .bind(status, eventId)
      .run();
  return {
    admin,
    captain,
    player,
    eventId,
    teamId,
    opponentId,
    create,
    enter,
    result,
    finish,
  };
}

async function history(path: string) {
  const response = await request(path);
  expect(response.status).toBe(200);
  return response.json<LineupHistoryPage>();
}

it("upgrades completed result history from 0040 without losing immutable scores or sources", async () => {
  const split = env.TEST_MIGRATIONS.findIndex((m) =>
    m.name.startsWith("0041_"),
  );
  expect(split).toBeGreaterThan(0);
  await reset();
  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS.slice(0, split));
  const { teamId, opponentId, enter, result, finish } = await setup();
  await enter(teamId);
  await enter(opponentId);
  await result("original").run();
  await finish();
  const read = () =>
    env.DB.prepare(
      "SELECT * FROM lineup_results WHERE id = 'original'",
    ).first();
  const saved = await read();
  expect(saved).toMatchObject({ score: 2, opponent_score: 1 });
  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS.slice(split));
  expect(await read()).toEqual(saved);
  expect(
    (await env.DB.prepare("PRAGMA foreign_key_check").all()).results,
  ).toEqual([]);
  await expect(
    env.DB.prepare("DELETE FROM lineup_results WHERE id = 'original'").run(),
  ).rejects.toThrow(/immutable/);
});

it("reserves eligible lineups once and enforces locks across member, captain, invitation and moderator writes", async () => {
  const {
    admin,
    captain,
    player,
    eventId,
    teamId,
    opponentId,
    enter,
    result,
    finish,
    create,
  } = await setup();
  const base = `/teams/${teamId}`;
  expect(
    (await request("/admin/lineups", "POST", { eventId }, admin)).status,
  ).toBe(404);
  const invite = await (
    await request(base + "/invitations", "POST", { expectedId: null }, captain)
  ).json<{ invitation: { id: string; code: string } }>();
  const memberId = player.account.id;
  const joinedAt = await env.DB.prepare(
    "SELECT joined_at FROM team_members WHERE user_id = ?",
  )
    .bind(memberId)
    .first("joined_at");
  const { offer } = await (
    await request(base + "/handover", "POST", { nomineeId: memberId }, captain)
  ).json<{ offer: { id: string } }>();
  await enter(teamId);
  await expect(enter(teamId)).rejects.toThrow();
  const third = await create("THR", []);
  const simultaneous = await Promise.allSettled([
    enter(opponentId),
    enter(third),
  ]);
  expect(simultaneous.map((r) => r.status).sort()).toEqual([
    "fulfilled",
    "rejected",
  ]);
  const accepted = simultaneous[0].status === "fulfilled" ? opponentId : third;
  expect(await (await request(base)).json()).toMatchObject({
    team: { locked: true },
  });
  expect(await history(base + "/history")).toMatchObject({
    events: [{ eventId, opponent: null, bestOf: null, result: null }],
  });
  for (const response of [
    await request(base + "/leave", "POST", { joinedAt }, player),
    await request(base + "/remove", "POST", { memberId, joinedAt }, captain),
    await request(
      base + "/position",
      "POST",
      { memberId, joinedAt, position: "substitute" },
      captain,
    ),
    await request(
      base + "/invitations",
      "POST",
      { expectedId: invite.invitation.id },
      captain,
    ),
    await request(
      "/team-invitations/join",
      "POST",
      { code: invite.invitation.code },
      admin,
    ),
    await request(base + "/handover", "POST", { nomineeId: memberId }, captain),
    await request(
      `/me/team-handovers/${offer.id}/accept`,
      "POST",
      undefined,
      player,
    ),
    await request(
      base + "/settings",
      "PATCH",
      {
        expectedRevision: 0,
        name: "New Name",
        tag: "ONE",
      },
      captain,
    ),
    await request(
      base + "/close",
      "POST",
      { name: "Squad ONE", tag: "ONE" },
      captain,
    ),
    await request(
      "/admin" + base + "/delete",
      "POST",
      { reason: "Example reason" },
      admin,
    ),
  ])
    expect(response.status).toBe(409);
  const match = crypto.randomUUID();
  await expect(result(match, accepted, 1).run()).rejects.toThrow();
  await result(match, accepted).run();
  await expect(result(match, accepted).run()).rejects.toThrow();
  expect(
    (await request(base + "/leave", "POST", { joinedAt }, player)).status,
  ).toBe(409);
  await finish();
  await expect(finish("active")).rejects.toThrow();
  await expect(result(crypto.randomUUID(), accepted).run()).rejects.toThrow();
  expect(
    (await request(base + "/leave", "POST", { joinedAt }, player)).status,
  ).toBe(200);
});

it("retains confirmed team and player results by lineup after renames and closure, excluding private fields", async () => {
  const { captain, teamId, opponentId, player, enter, result, finish } =
    await setup();
  const playerId = player.account.id;
  const ownership = crypto.randomUUID();
  await env.DB.prepare(
    "INSERT INTO faceit_links (id,user_id,player_id) VALUES (?,?,'synthetic-account')",
  )
    .bind(ownership, playerId)
    .run();
  await enter(teamId);
  await enter(opponentId);
  expect(
    await env.DB.prepare(
      "SELECT faceit_link_id FROM lineup_players WHERE user_id = ?",
    )
      .bind(playerId)
      .first("faceit_link_id"),
  ).toBe(ownership);
  await result(crypto.randomUUID()).run();
  await finish();
  expect(
    (await history(`/teams/${opponentId}/history`)).events[0],
  ).toMatchObject({
    team: { id: opponentId },
    opponent: { id: teamId },
    result: { score: 1, opponentScore: 2 },
  });
  await env.DB.prepare(
    "UPDATE teams SET name = 'Later Name', name_key = 'later name' WHERE id = ?",
  )
    .bind(teamId)
    .run();
  expect(
    (
      await request(
        `/teams/${teamId}/close`,
        "POST",
        { name: "Later Name", tag: "ONE" },
        captain,
      )
    ).status,
  ).toBe(200);
  const past = await history(`/players/${playerId}/history`);
  expect(past).toEqual(await history(`/teams/${teamId}/history`));
  expect(past.events).toHaveLength(1);
  expect(past.events[0]).toMatchObject({
    team: { id: teamId, name: "Squad ONE" },
    opponent: { id: opponentId },
    result: { score: 2, opponentScore: 1 },
    lineup: expect.arrayContaining([
      {
        id: playerId,
        username: "EventPlayer",
        role: "member",
        position: "starter",
      },
    ]),
  });
  expect(JSON.stringify(past)).not.toContain("Private referee record");
  expect(JSON.stringify(past)).not.toContain(ownership);
  await env.DB.prepare(
    "UPDATE users SET deleted_at = '2025-01-01T00:00:00.000Z' WHERE id = ?",
  )
    .bind(playerId)
    .run();
  const after = await history(`/teams/${teamId}/history`);
  expect(after.events[0].lineup).toHaveLength(5);
  expect(JSON.stringify(after)).not.toContain(playerId);
  expect((await history(`/players/${playerId}/history`)).events).toEqual([]);
});

it("keeps corrections specific to the moderated field and value across renames and closure", async () => {
  const { admin, captain, player, teamId, opponentId, enter, result, finish } =
    await setup();
  await enter(teamId);
  await enter(opponentId);
  await result(crypto.randomUUID()).run();
  await finish();
  const teamPath = `/teams/${teamId}`;
  const historyPath = teamPath + "/history";
  const correct = (fields: { name?: string; tag?: string }) =>
    request(
      "/admin" + teamPath,
      "PATCH",
      { ...fields, reason: "Correction" },
      admin,
    );
  const rename = async (name: string, tag: string) => {
    await env.DB.prepare(
      "UPDATE teams SET name = ?1, name_key = lower(?1), tag = ?2, tag_key = lower(?2) WHERE id = ?3",
    )
      .bind(name, tag, teamId)
      .run();
  };
  await rename("Second Club", "ONE");
  expect((await correct({ name: "Second Club", tag: "NEW" })).status).toBe(200);
  const original = { id: teamId, name: "Squad ONE", tag: "NEW" };
  expect((await history(historyPath)).events[0].team).toEqual(original);
  expect((await correct({ name: "Third Club" })).status).toBe(200);
  expect((await history(historyPath)).events[0].team).toEqual(original);
  expect((await correct({ tag: "TWO" })).status).toBe(409);
  expect((await history(historyPath)).events[0].team).toEqual(original);
  expect((await correct({ tag: "FIX" })).status).toBe(200);
  await rename("Final Club", "END");
  const expected = { ...original, tag: "FIX" };
  expect((await history(historyPath)).events[0].team).toEqual(expected);
  expect(
    (
      await request(
        teamPath + "/close",
        "POST",
        { name: "Final Club", tag: "END" },
        captain,
      )
    ).status,
  ).toBe(200);
  expect(
    (await history(`/players/${player.account.id}/history`)).events[0].team,
  ).toEqual(expected);
  expect(
    (await history(`/teams/${opponentId}/history`)).events[0].opponent,
  ).toEqual(expected);
  expect(
    await env.DB.prepare(
      "SELECT name, tag FROM lineup_team_snapshots WHERE team_id = ?",
    )
      .bind(teamId)
      .first(),
  ).toEqual({ name: "Squad ONE", tag: "ONE" });
});

it("uses the deletion index for the archive publication check", async () => {
  const plan = await env.DB.prepare(
    "EXPLAIN QUERY PLAN SELECT 1 FROM moderation_log WHERE team_id = ? AND action = 'delete'",
  )
    .bind(crypto.randomUUID())
    .all<{ detail: string }>();
  expect(plan.results.map((step) => step.detail)).toContainEqual(
    expect.stringMatching(
      /SEARCH moderation_log USING .*moderation_team_deletions/,
    ),
  );
});

it("preserves previously moderated displays across upgrade without publishing pending edits", async () => {
  const index = env.TEST_MIGRATIONS.findIndex((m) => m.name.startsWith("0038"));
  expect(index).toBeGreaterThan(0);
  await reset();
  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS.slice(0, index));
  const { teamId, opponentId, admin, enter, finish, eventId } = await setup();
  await enter(teamId);
  await enter(opponentId);
  await finish();
  await env.DB.batch([
    env.DB.prepare(
      "UPDATE teams SET name = 'Corrected', name_key = 'corrected' WHERE id = ?",
    ).bind(teamId),
    env.DB.prepare(
      "INSERT INTO moderation_log(actor_id,team_id,team_name,action,reason) SELECT ?,id,name,'edit','Correction' FROM teams",
    ).bind(admin.account.id),
    env.DB.prepare(
      "UPDATE teams SET name = 'Private draft', name_key = 'private draft', status = 'pending' WHERE id = ?",
    ).bind(opponentId),
  ]);
  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS.slice(index));
  await env.DB.batch([
    env.DB.prepare(
      "UPDATE teams SET name = 'Later', name_key = 'later' WHERE id = ?",
    ).bind(teamId),
    env.DB.prepare(
      "UPDATE teams SET name = 'Published', name_key = 'published', status = 'approved' WHERE id = ?",
    ).bind(opponentId),
  ]);
  expect((await history(`/teams/${teamId}/history`)).events[0].team).toEqual({
    id: teamId,
    name: "Corrected",
    tag: "ONE",
  });
  expect(
    (await history(`/teams/${opponentId}/history`)).events[0].team,
  ).toEqual({
    id: opponentId,
    name: "—",
    tag: "—",
  });
  await env.DB.prepare("DELETE FROM lineup_events WHERE id = ?")
    .bind(eventId)
    .run();
  expect(
    await env.DB.prepare("SELECT 1 FROM lineup_identity_corrections").first(),
  ).toBeNull();
});

it("rejects incomplete or shared participants, bans and suspensions, and preserves active locks on erasure", async () => {
  const { player, enter, result, finish, teamId, admin, opponentId } =
    await setup();
  const member = player.account.id;
  await env.DB.prepare(
    "UPDATE team_members SET position = 'substitute' WHERE user_id = ?",
  )
    .bind(member)
    .run();
  await expect(enter(teamId)).rejects.toThrow();
  await env.DB.prepare(
    "UPDATE team_members SET position = 'starter' WHERE user_id = ?",
  )
    .bind(member)
    .run();
  await env.DB.prepare(
    "UPDATE users SET banned_at = '2025-01-01T00:00:00.000Z' WHERE id = ?",
  )
    .bind(member)
    .run();
  await expect(enter(teamId)).rejects.toThrow();
  await env.DB.prepare("UPDATE users SET banned_at = NULL WHERE id = ?")
    .bind(member)
    .run();
  await enter(teamId);
  await env.DB.prepare(
    "INSERT INTO team_members(team_id,user_id,role,position) VALUES (?,?,'member','substitute')",
  )
    .bind(opponentId, member)
    .run();
  await expect(enter(opponentId)).rejects.toThrow();
  await env.DB.prepare(
    "DELETE FROM team_members WHERE team_id = ? AND user_id = ?",
  )
    .bind(opponentId, member)
    .run();
  await enter(opponentId);
  await result(crypto.randomUUID()).run();
  await env.DB.prepare(
    "INSERT INTO team_moderation(team_id,status,reason,updated_by) VALUES (?,'suspended','Example moderation',?)",
  )
    .bind(teamId, admin.account.id)
    .run();
  await expect(result(crypto.randomUUID()).run()).rejects.toThrow();
  expect((await history(`/players/${member}/history`)).events).toEqual([]);
  expect(
    (await history(`/teams/${opponentId}/history`)).events[0].opponent,
  ).toBeNull();
  await env.DB.prepare(
    "UPDATE users SET deleted_at = '2025-01-01T00:00:00.000Z' WHERE id = ?",
  )
    .bind(member)
    .run();
  expect(
    await env.DB.prepare("SELECT COUNT(*) AS n FROM active_team_locks").first(
      "n",
    ),
  ).toBe(2);
  expect(
    await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM lineup_players WHERE user_id IS NULL",
    ).first("n"),
  ).toBe(1);
  await finish("cancelled");
  expect(
    await env.DB.prepare("SELECT COUNT(*) AS n FROM active_team_locks").first(
      "n",
    ),
  ).toBe(0);
  expect((await history(`/teams/${opponentId}/history`)).events).toEqual([]);
});

it("pages confirmed matches against distinct opponents and conceals moderated identities", async () => {
  const { admin, player, teamId, opponentId, create, enter, result, finish } =
    await setup(3, "Cup.~_-".padEnd(128, "a"));
  const third = await create("THR", []);
  for (const id of [teamId, opponentId, third]) await enter(id);
  await env.DB.batch(
    Array.from({ length: 21 }, (_, i) =>
      result(String(i).padStart(128, "x"), i % 2 === 0 ? opponentId : third),
    ),
  );
  await finish();
  const path = `/players/${player.account.id}/history`;
  const page = await history(path);
  expect(page.events).toHaveLength(20);
  expect(page.nextCursor).toBeTruthy();
  const last = await history(path + "?cursor=" + page.nextCursor);
  expect(last.nextCursor).toBeNull();
  const events = [...page.events, ...last.events];
  expect(new Set(events.map((e) => e.id)).size).toBe(21);
  expect(new Set(events.map((e) => e.opponent?.id))).toEqual(
    new Set([opponentId, third]),
  );
  expect((await request(path + "?cursor=???")).status).toBe(400);
  expect(
    (
      await request(
        `/admin/teams/${teamId}`,
        "PATCH",
        { name: "Safe name", reason: "Example edit" },
        admin,
      )
    ).status,
  ).toBe(200);
  expect((await history(path)).events[0].team.name).toBe("Safe name");
  await env.DB.prepare(
    "UPDATE users SET banned_at = '2025-01-01T00:00:00.000Z' WHERE id = ?",
  )
    .bind(player.account.id)
    .run();
  expect((await history(path)).events).toEqual([]);
  expect(
    JSON.stringify(await history(`/teams/${teamId}/history`)),
  ).not.toContain(player.account.id);
});

it("enforces storage locks while letting an erased captain or final member leave anonymously", async () => {
  const { teamId, captain, player, admin, enter, eventId } = await setup();
  await enter(teamId);
  for (const statement of [
    env.DB.prepare("DELETE FROM team_members WHERE user_id = ?").bind(
      player.account.id,
    ),
    env.DB.prepare(
      "UPDATE team_members SET position = 'substitute' WHERE user_id = ?",
    ).bind(player.account.id),
    env.DB.prepare(
      "INSERT INTO team_members(team_id,user_id,role,position) VALUES (?,?,'member','substitute')",
    ).bind(teamId, admin.account.id),
    env.DB.prepare("UPDATE teams SET captain_id = ? WHERE id = ?").bind(
      player.account.id,
      teamId,
    ),
    env.DB.prepare("DELETE FROM teams WHERE id = ?").bind(teamId),
    env.DB.prepare("DELETE FROM lineup_entries WHERE team_id = ?").bind(teamId),
  ])
    await expect(statement.run()).rejects.toThrow();
  await env.DB.prepare(
    "UPDATE users SET deleted_at = '2025-01-01T00:00:00.000Z' WHERE id = ?",
  )
    .bind(captain.account.id)
    .run();
  expect(
    await env.DB.prepare("SELECT captain_id FROM teams WHERE id = ?")
      .bind(teamId)
      .first(),
  ).toEqual({ captain_id: null });
  await expect(
    env.DB.prepare("UPDATE teams SET captain_id = ? WHERE id = ?")
      .bind(player.account.id, teamId)
      .run(),
  ).rejects.toThrow();
  await env.DB.prepare(
    "UPDATE users SET deleted_at = '2025-01-01T00:00:00.000Z' WHERE id IN (SELECT user_id FROM team_members WHERE team_id = ?)",
  )
    .bind(teamId)
    .run();
  expect(
    await env.DB.prepare("SELECT id FROM teams WHERE id = ?")
      .bind(teamId)
      .first(),
  ).toBeNull();
  expect(
    await env.DB.prepare(
      "SELECT count(*) AS n FROM lineup_players WHERE user_id IS NULL",
    ).first("n"),
  ).toBe(6);
  await env.DB.prepare("DELETE FROM lineup_events WHERE id = ?")
    .bind(eventId)
    .run();
  expect(
    await env.DB.prepare("SELECT count(*) AS n FROM lineup_players").first("n"),
  ).toBe(0);
});

it("reserves the registered CS2 identity even after a later FACEIT transfer", async () => {
  const { teamId, opponentId, player, enter } = await setup();
  const link = crypto.randomUUID();
  await env.DB.prepare(
    "INSERT INTO faceit_links(id,user_id,player_id) VALUES (?,?,'provider-player')",
  )
    .bind(link, player.account.id)
    .run();
  await enter(teamId);
  await env.DB.prepare(
    "UPDATE faceit_links SET unlinked_at = '2025-01-01T00:00:00.000Z' WHERE id = ?",
  )
    .bind(link)
    .run();
  await env.DB.prepare(
    "INSERT INTO faceit_links(id,user_id,player_id) SELECT ?,captain_id,'provider-player' FROM teams WHERE id = ?",
  )
    .bind(crypto.randomUUID(), opponentId)
    .run();
  await expect(enter(opponentId)).rejects.toThrow(/Ineligible lineup/);
  expect(
    await env.DB.prepare("SELECT count(*) AS n FROM lineup_entries").first("n"),
  ).toBe(1);
});

it("keeps a private event reservation through erasure and releases it independently for each event", async () => {
  const { teamId, opponentId, player, enter, eventId, finish } = await setup();
  const providerId = "synthetic-reserved-player";
  await env.DB.prepare(
    "INSERT INTO faceit_links(id,user_id,player_id) VALUES (?,?,?)",
  )
    .bind(crypto.randomUUID(), player.account.id, providerId)
    .run();
  await enter(teamId);
  const reserved = async () =>
    (
      await env.DB.prepare(
        "SELECT * FROM lineup_faceit_reservations ORDER BY event_id",
      ).all()
    ).results;
  expect(await reserved()).toEqual([
    { event_id: eventId, player_id: providerId },
  ]);
  await env.DB.prepare(
    "UPDATE users SET deleted_at = '2024-01-01T00:00:00.000Z' WHERE id = ?",
  )
    .bind(player.account.id)
    .run();
  expect(
    await env.DB.prepare("SELECT id FROM faceit_links").first(),
  ).toBeNull();
  expect(
    await env.DB.prepare(
      "SELECT user_id, faceit_link_id FROM lineup_players WHERE user_id IS NULL",
    ).first(),
  ).toEqual({ user_id: null, faceit_link_id: null });
  expect(await reserved()).toEqual([
    { event_id: eventId, player_id: providerId },
  ]);
  expect(
    JSON.stringify(await history(`/teams/${teamId}/history`)),
  ).not.toContain(providerId);
  await env.DB.prepare(
    "INSERT INTO faceit_links(id,user_id,player_id) SELECT ?,captain_id,? FROM teams WHERE id = ?",
  )
    .bind(crypto.randomUUID(), providerId, opponentId)
    .run();
  await expect(enter(opponentId)).rejects.toThrow(/Ineligible lineup/);
  for (const id of ["another", "temporary"]) {
    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO lineup_events(id,name,game,capacity) VALUES (?, 'Another Cup', 'cs2', 2)",
      ).bind(id),
      env.DB.prepare(
        "INSERT INTO lineup_entries(event_id,team_id) VALUES (?,?)",
      ).bind(id, opponentId),
    ]);
  }
  expect(await reserved()).toHaveLength(3);
  await finish();
  expect(await reserved()).toHaveLength(2);
  await env.DB.prepare(
    "UPDATE lineup_events SET status = 'cancelled' WHERE id = 'another'",
  ).run();
  expect(await reserved()).toEqual([
    { event_id: "temporary", player_id: providerId },
  ]);
  await env.DB.prepare(
    "DELETE FROM lineup_events WHERE id = 'temporary'",
  ).run();
  expect(await reserved()).toEqual([]);
  expect(
    await env.DB.prepare("SELECT player_id FROM faceit_links").first(
      "player_id",
    ),
  ).toBe(providerId);
});

it("keeps FACEIT reservations separate from Valorant lineups", async () => {
  const { teamId, player } = await setup();
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO faceit_links(id,user_id,player_id) VALUES (?,?,'synthetic-other-game')",
    ).bind(crypto.randomUUID(), player.account.id),
    env.DB.prepare("UPDATE teams SET game = 'valorant' WHERE id = ?").bind(
      teamId,
    ),
    env.DB.prepare(
      "INSERT INTO lineup_events(id,name,game,capacity) VALUES ('other','Other Cup','valorant',2)",
    ),
    env.DB.prepare(
      "INSERT INTO lineup_entries(event_id,team_id) VALUES ('other',?)",
    ).bind(teamId),
  ]);
  expect(
    await env.DB.prepare("SELECT * FROM lineup_faceit_reservations").first(),
  ).toBeNull();
  expect(
    await env.DB.prepare(
      "SELECT faceit_link_id FROM lineup_players WHERE user_id = ?",
    )
      .bind(player.account.id)
      .first(),
  ).toEqual({ faceit_link_id: null });
});

it("rejects IDs and timestamps that would break public history cursors", async () => {
  const { eventId, teamId, opponentId, enter, result } = await setup();
  await enter(teamId);
  await enter(opponentId);
  for (const id of ["", "a".repeat(129), "界".repeat(128), "lineup:one"]) {
    await expect(
      env.DB.prepare(
        "INSERT INTO lineup_events(id,name,game,capacity) VALUES (?, 'Other Cup', 'cs2', 2)",
      )
        .bind(id)
        .run(),
    ).rejects.toThrow(/CHECK constraint/);
    await expect(result(id).run()).rejects.toThrow(/CHECK constraint/);
  }
  for (const invalid of [
    "2024-01-01 12:00:00",
    "2024-02-31T12:00:00.000Z",
    "2024-12-31T24:00:00.000Z",
  ]) {
    await expect(
      env.DB.prepare(
        "INSERT INTO lineup_events(id,name,game,capacity,created_at) VALUES ('invalid','Other Cup','cs2',2,?)",
      )
        .bind(invalid)
        .run(),
    ).rejects.toThrow(/CHECK constraint/);
    await expect(
      env.DB.prepare(
        "INSERT INTO lineup_results(id,event_id,team_id,opponent_id,best_of,score,opponent_score,source,confirmed_at) VALUES ('invalid',?,?,?,1,1,0,'Synthetic record',?)",
      )
        .bind(eventId, teamId, opponentId, invalid)
        .run(),
    ).rejects.toThrow(/CHECK constraint/);
  }
});

it("rejects deletions of individual snapshots, players, results and reservations while allowing event cleanup", async () => {
  const { eventId, teamId, opponentId, player, enter, result } = await setup();
  await env.DB.prepare(
    "INSERT INTO faceit_links(id,user_id,player_id) VALUES (?,?,'synthetic-account')",
  )
    .bind(crypto.randomUUID(), player.account.id)
    .run();
  await enter(teamId);
  await enter(opponentId);
  await result(crypto.randomUUID()).run();
  for (const statement of [
    env.DB.prepare("DELETE FROM lineup_team_snapshots WHERE team_id = ?").bind(
      teamId,
    ),
    env.DB.prepare("DELETE FROM lineup_players WHERE user_id = ?").bind(
      player.account.id,
    ),
    env.DB.prepare("DELETE FROM lineup_results WHERE event_id = ?").bind(
      eventId,
    ),
    env.DB.prepare(
      "DELETE FROM lineup_faceit_reservations WHERE event_id = ?",
    ).bind(eventId),
  ])
    await expect(statement.run()).rejects.toThrow(/immutable/);
  await env.DB.prepare("DELETE FROM lineup_events WHERE id = ?")
    .bind(eventId)
    .run();
  expect(
    await env.DB.prepare(
      `SELECT (SELECT count(*) FROM lineup_entries) + (SELECT count(*) FROM lineup_team_snapshots)
      + (SELECT count(*) FROM lineup_players) + (SELECT count(*) FROM lineup_results)
      + (SELECT count(*) FROM lineup_faceit_reservations) AS n`,
    ).first("n"),
  ).toBe(0);
});
