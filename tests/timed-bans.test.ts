import { applyD1Migrations, reset } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { expect, it } from "vitest";
import type { AdminUser } from "../shared/contracts";
import {
  legacyPlayer,
  login,
  password,
  register,
  request,
  type Client,
} from "./client";

async function setup() {
  const staff = await register("TimedStaff");
  const player = await register("TimedPlayer");
  await env.DB.prepare("UPDATE users SET is_admin = 1 WHERE id = ?")
    .bind(staff.account.id)
    .run();
  const url = `/admin/users/${player.account.id}`;
  const ban = (durationHours?: unknown, reviewed?: AdminUser, actor = staff) =>
    request(
      url + "/ban",
      "POST",
      {
        reason: "Synthetic restriction",
        durationHours,
        expectedRevision: reviewed?.banRevision,
      },
      actor,
    );
  const unban = (reviewed?: AdminUser) =>
    request(
      url + "/unban",
      "POST",
      {
        reason: "Appeal accepted",
        expectedRevision: reviewed?.banRevision,
      },
      staff,
    );
  const get = async <T = unknown>(path: string, client: Client = staff) => {
    const response = await request(path, "GET", undefined, client);
    expect(response.status).toBe(200);
    return response.json<T>();
  };
  const current = async () =>
    (await get<{ users: AdminUser[] }>("/admin/users?q=TimedPlayer")).users[0];
  return { staff, player, ban, unban, current, get };
}

it("preserves indefinite sanctions when upgrading from 0033", async () => {
  await reset();
  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS.slice(0, 33));
  const captain = await legacyPlayer("OldCaptain");
  const admin = await legacyPlayer("OldStaff");
  const team = crypto.randomUUID();
  await env.DB.batch([
    env.DB.prepare(
      "UPDATE users SET banned_at = '2024-01-01T00:00:00.000Z', ban_reason = 'Legacy ban' WHERE id = ?",
    ).bind(captain),
    env.DB.prepare("UPDATE users SET is_admin = 1 WHERE id = ?").bind(admin),
    env.DB.prepare(
      "INSERT INTO teams (id,name,name_key,tag,tag_key,captain_id) VALUES (?, 'Legacy roster','legacy roster','LEG','leg',?)",
    ).bind(team, captain),
    env.DB.prepare(
      "INSERT INTO team_moderation (team_id,status,reason,updated_by) VALUES (?, 'suspended','Legacy suspension',?)",
    ).bind(team, admin),
  ]);
  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS.slice(33));
  const staff = await login("OldStaff");
  expect(
    await (await request("/admin/bans", "GET", undefined, staff)).json(),
  ).toMatchObject({
    users: [{ id: captain, bannedUntil: null, banReason: "Legacy ban" }],
  });
  expect(
    await (
      await request("/admin/teams?status=suspended", "GET", undefined, staff)
    ).json(),
  ).toMatchObject({
    teams: [
      { id: team, suspendedUntil: null, statusReason: "Legacy suspension" },
    ],
  });
});

it("expires a player ban across sign-in, recovery, chat, search, rosters and administration without restoring sessions", async () => {
  const { staff, player, ban, current, get, unban } = await setup();
  const { id, username, email } = player.account;
  const second = await login(username);
  const conversation = await request(
    "/conversations",
    "POST",
    { playerId: id },
    staff,
  );
  const { conversationId } = await conversation.json<{
    conversationId: string;
  }>();
  const send = () =>
    request(
      `/conversations/${conversationId}/messages`,
      "POST",
      { body: "Hello again", clientId: crypto.randomUUID() },
      staff,
    );
  const team = crypto.randomUUID();
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO teams (id,name,name_key,tag,tag_key,captain_id,status) VALUES (?, 'Timed roster','timed roster','TMR','tmr',?,'approved')",
    ).bind(team, id),
    env.DB.prepare(
      "INSERT INTO team_members(team_id,user_id,role) VALUES (?,?,'captain')",
    ).bind(team, id),
  ]);
  const requestRecovery = async () => {
    expect(
      (await request("/auth/recovery/request", "POST", { email })).status,
    ).toBe(202);
    return env.DB.prepare(
      "SELECT COUNT(*) AS n FROM account_email_challenges WHERE user_id = ? AND kind = 'recovery'",
    )
      .bind(id)
      .first("n");
  };
  expect(await requestRecovery()).toBe(1);
  expect((await ban(24)).status).toBe(200);
  const banned = await current();
  expect(Date.parse(banned.bannedUntil!) - Date.parse(banned.bannedAt!)).toBe(
    86400000,
  );
  expect(await get("/admin/bans")).toMatchObject({
    users: [{ id, bannedUntil: banned.bannedUntil }],
  });
  expect(await get("/admin/overview")).toMatchObject({ players: 1, banned: 1 });
  expect(await get("/sync")).toMatchObject({
    conversations: [{ unavailable: true }],
  });
  expect((await send()).status).toBe(403);
  expect(await get("/teams/" + team)).toMatchObject({
    team: { members: [], captainId: null },
  });
  expect(
    (await request("/auth/login", "POST", { identifier: username, password }))
      .status,
  ).toBe(403);
  expect((await request("/players/" + id)).status).toBe(404);
  expect(await get("/search?q=TimedPlayer")).toMatchObject({ players: [] });
  expect(await requestRecovery()).toBe(0);
  expect(
    await env.DB.prepare("SELECT COUNT(*) AS n FROM sessions WHERE user_id = ?")
      .bind(id)
      .first("n"),
  ).toBe(0);
  await env.DB.prepare(
    "UPDATE users SET banned_at = '2020-01-01T00:00:00.000Z', banned_until = '2020-01-02T00:00:00.000Z' WHERE id = ?",
  )
    .bind(id)
    .run();
  expect(await current()).toMatchObject({
    bannedAt: null,
    bannedUntil: null,
    banReason: null,
  });
  expect(await get("/admin/bans")).toMatchObject({ users: [] });
  expect(await get("/admin/overview")).toMatchObject({ players: 2, banned: 0 });
  expect(await get("/sync")).toMatchObject({
    conversations: [{ unavailable: false }],
  });
  expect((await send()).ok).toBe(true);
  expect(await get("/teams/" + team)).toMatchObject({
    team: { members: [{ id }], captainId: id },
  });
  expect(await get("/search?q=TimedPlayer")).toMatchObject({
    players: [{ id }],
  });
  expect(await get("/players/" + id)).toMatchObject({ player: { id } });
  expect(await requestRecovery()).toBe(1);
  for (const old of [player, second])
    expect((await request("/sync", "GET", undefined, old)).status).toBe(401);
  expect((await login(username)).account.id).toBe(id);
  expect((await unban(banned)).status).toBe(409);
  expect((await ban()).status).toBe(409);
  expect((await ban(undefined, await current())).status).toBe(200);
  expect((await unban(banned)).status).toBe(409);
  expect(await get("/admin/actions")).toMatchObject({
    actions: [
      { action: "ban", expiresAt: null },
      { action: "ban", expiresAt: banned.bannedUntil },
    ],
  });
});

it("rejects stale decisions after an indefinite ban is lifted and replaced", async () => {
  const { ban, unban, current, get } = await setup();
  const active = await current();
  expect((await ban()).status).toBe(200);
  const first = await current();
  expect((await unban()).status).toBe(400);
  expect((await unban(first)).status).toBe(200);
  expect((await ban(24, active)).status).toBe(409);
  expect((await ban(undefined, await current())).status).toBe(200);
  const replacement = await current();
  expect(replacement.banRevision).toBeGreaterThan(first.banRevision);
  expect((await unban(first)).status).toBe(409);
  expect((await unban()).status).toBe(400);
  expect(await current()).toEqual(replacement);
  expect(await get("/admin/actions")).toMatchObject({
    actions: [{ action: "ban" }, { action: "unban" }, { action: "ban" }],
  });
});

it("validates duration, serializes simultaneous decisions and protects early unbans", async () => {
  const { player, ban, unban, current, get } = await setup();
  expect((await ban(1, undefined, player)).status).toBe(403);
  for (const invalid of [-1, 0, 1.5, 2, 721, "24", null])
    expect((await ban(invalid)).status).toBe(400);
  const responses = await Promise.all([ban(168), ban(720)]);
  expect(responses.map((r) => r.status).sort()).toEqual([200, 409]);
  const original = await current();
  expect([168, 720]).toContain(
    (Date.parse(original.bannedUntil!) - Date.parse(original.bannedAt!)) /
      3600000,
  );
  expect((await unban()).status).toBe(400);
  expect((await unban(original)).status).toBe(200);
  expect((await ban(1, await current())).status).toBe(200);
  expect((await unban(original)).status).toBe(409);
  const latest = await current();
  expect((await unban(latest)).status).toBe(200);
  expect(await get("/admin/actions")).toMatchObject({
    actions: [
      { action: "unban", expiresAt: null },
      { action: "ban", expiresAt: latest.bannedUntil },
      { action: "unban", expiresAt: null },
      { action: "ban", expiresAt: original.bannedUntil },
    ],
  });
});
