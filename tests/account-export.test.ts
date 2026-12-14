import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import type { ExportPage } from "../shared/account-export";
import { sha256 } from "../worker/core";
import { login, password, register, request } from "./client";

const endpoint = "/account/privacy/export";
const credentials = { currentPassword: password };

describe("account data export", () => {
  it("exports only account-owned fields and manually authored messages", async () => {
    const owner = await register("ExportOwner");
    const peer = await register("ExportPeer");
    const ownerId = owner.account.id;
    const peerId = peer.account.id;
    const opened = await request(
      "/conversations",
      "POST",
      { playerId: peerId },
      owner,
    );
    const { conversationId } = (await opened.json()) as {
      conversationId: string;
    };
    const insert = env.DB.prepare(
      "INSERT INTO messages (conversation_id, sender_id, client_id, body) VALUES (?, ?, ?, ?)",
    );
    const reportId = crypto.randomUUID();
    await env.DB.batch([
      insert.bind(
        conversationId,
        ownerId,
        crypto.randomUUID(),
        "Player-authored text",
      ),
      insert.bind(
        conversationId,
        peerId,
        crypto.randomUUID(),
        "Private incoming text",
      ),
      insert.bind(
        conversationId,
        ownerId,
        "review:" + crypto.randomUUID(),
        "Private review notice",
      ),
      env.DB.prepare(
        `INSERT INTO reports(id, reporter_id, reported_user_id, conversation_id, message_id, reason, evidence_json)
        SELECT ?, ?, ?, ?, id, 'Confidential report reason', '[]' FROM messages WHERE body = 'Player-authored text'`,
      ).bind(reportId, peerId, ownerId, conversationId),
      env.DB.prepare(
        "INSERT INTO faceit_links(id,user_id,player_id,nickname,level) VALUES (?,?,'my-provider-id','MyAlias',7), (?,?,'other-provider-id','OtherAlias',5)",
      ).bind(crypto.randomUUID(), ownerId, crypto.randomUUID(), peerId),
    ]);
    const team = await request(
      "/teams",
      "POST",
      { name: "Example Team", tag: "EXT", game: "cs2" },
      owner,
    );
    expect(team.status).toBe(201);
    const response = await request(endpoint, "POST", credentials, owner);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("content-disposition")).toContain("attachment");
    const result = (await response.json()) as ExportPage;
    expect(result).toMatchObject({
      version: 1,
      account: {
        id: ownerId,
        email: owner.account.email,
        language: "en",
        gaming: owner.account.gaming,
      },
      gameAccounts: [],
      faceitLinks: [
        { playerId: "my-provider-id", nickname: "MyAlias", level: 7 },
      ],
      teamMemberships: [
        {
          name: "Example Team",
          game: "cs2",
          role: "captain",
          position: "starter",
        },
      ],
      messages: [
        {
          body: "Player-authored text",
          conversation: expect.stringMatching(/^[a-f0-9]{24}$/),
        },
      ],
    });
    expect(result.continuation).toBeUndefined();
    const text = JSON.stringify(result);
    for (const excluded of [
      conversationId,
      peerId,
      peer.account.username,
      peer.account.email,
      peer.csrf,
      owner.csrf,
      reportId,
      password,
      "password_hash",
      "token_hash",
      "Private incoming text",
      "Confidential report reason",
      "Private review notice",
      "other-provider-id",
    ]) {
      expect(text).not.toContain(excluded);
    }
    const second = (await (
      await request(endpoint, "POST", credentials, owner)
    ).json()) as ExportPage;
    expect(second.messages[0].conversation).not.toEqual(
      result.messages[0].conversation,
    );
  });

  it("keeps membership details but masks unpublished and suspended team identities for non-captains", async () => {
    const captain = await register("ExportCaptain");
    const member = await register("ExportMember");
    const created = await request(
      "/teams",
      "POST",
      { name: "Original Team", tag: "ORG", game: "cs2" },
      captain,
    );
    const { team } = await created.json<{ team: { id: string } }>();
    const joinedAt = "2026-01-02T03:04:05.000Z";
    await env.DB.batch([
      env.DB.prepare("UPDATE teams SET status = 'approved' WHERE id = ?").bind(
        team.id,
      ),
      env.DB.prepare(
        "INSERT INTO team_members(team_id,user_id,role,position,joined_at) VALUES (?,?,'member','substitute',?)",
      ).bind(team.id, member.account.id, joinedAt),
    ]);
    const memberships = async (viewer = member) => {
      const response = await request(endpoint, "POST", credentials, viewer);
      expect(response.status).toBe(200);
      return (await response.json<ExportPage>()).teamMemberships;
    };
    const hidden = {
      name: null,
      tag: null,
      role: "member",
      position: "substitute",
      game: "cs2",
      joinedAt,
    };
    const edited = { name: "Revised Team", tag: "REV" };
    const change = await request(
      `/teams/${team.id}/settings`,
      "PATCH",
      {
        ...edited,
        expectedRevision: 0,
        game: "cs2",
      },
      captain,
    );
    expect(change.status).toBe(200);
    expect(await memberships()).toEqual([hidden]);
    await env.DB.prepare("UPDATE teams SET status = 'rejected' WHERE id = ?")
      .bind(team.id)
      .run();
    expect(await memberships()).toEqual([hidden]);
    await env.DB.batch([
      env.DB.prepare("UPDATE teams SET status = 'approved' WHERE id = ?").bind(
        team.id,
      ),
      env.DB.prepare(
        "INSERT INTO team_moderation(team_id,status,reason,updated_by) VALUES (?,'suspended','Synthetic suspension',?)",
      ).bind(team.id, captain.account.id),
    ]);
    expect(await memberships()).toEqual([hidden]);
    expect(await memberships(captain)).toMatchObject([
      { ...edited, role: "captain" },
    ]);
    await env.DB.prepare(
      "UPDATE team_moderation SET status = 'review' WHERE team_id = ?",
    )
      .bind(team.id)
      .run();
    expect(await memberships()).toEqual([{ ...hidden, ...edited }]);
  });

  it("bounds each page and rejects continuation outside its authenticated session", async () => {
    const owner = await register("PagedPlayer");
    const peer = await register("PagedPeer");
    const linkedAt = "2026-01-02T03:04:05.000Z";
    await env.DB.prepare(
      `INSERT INTO player_game_accounts
        (id, user_id, provider, game, lookup, region, external_id, display_name, play_hours,
         verification, source, synced_at, verified_at, created_at)
       VALUES
        ('peer-link', ?1, 'steam', 'cs2', 'peer', NULL, '76561198000000043', 'Peer', 50, 'pending', 'live', ?3, NULL, ?3),
        ('own-steam', ?2, 'steam', 'cs2', 'entry', NULL, '76561198000000042', 'Entry', 200, 'verified', 'live', ?3, ?3, ?3),
        ('own-faceit', ?2, 'faceit', 'cs2', 'support', NULL, 'sample-faceit', 'Support', NULL, 'pending', 'sandbox', ?3, NULL, ?3),
        ('own-riot', ?2, 'riot', 'valorant', 'Duelist#EUW', 'europe', 'sample-riot', 'Duelist#EUW', NULL, 'pending', 'live', ?3, NULL, ?3)`,
    )
      .bind(peer.account.id, owner.account.id, linkedAt)
      .run();
    const opened = await request(
      "/conversations",
      "POST",
      { playerId: peer.account.id },
      owner,
    );
    const { conversationId } = (await opened.json()) as {
      conversationId: string;
    };
    await env.DB.prepare(
      `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<102)
      INSERT INTO messages(conversation_id,sender_id,body,client_id) SELECT ?, ?, 'Message '||i, 'fixture-'||i FROM n`,
    )
      .bind(conversationId, owner.account.id)
      .run();
    const first = (await (
      await request(endpoint, "POST", credentials, owner)
    ).json()) as ExportPage;
    expect(first.gameAccounts).toEqual([
      expect.objectContaining({ provider: "faceit", source: "sandbox" }),
      expect.objectContaining({
        provider: "riot",
        region: "europe",
        verification: "pending",
      }),
      {
        provider: "steam",
        game: "cs2",
        lookup: "entry",
        region: null,
        externalId: "76561198000000042",
        displayName: "Entry",
        elo: null,
        skillLevel: null,
        rankLabel: null,
        playHours: 200,
        verification: "verified",
        source: "live",
        syncedAt: linkedAt,
        verifiedAt: linkedAt,
        linkedAt,
      },
    ]);
    expect(JSON.stringify(first.gameAccounts)).not.toMatch(
      /verificationCode|CGP-|own-|peer-link|76561198000000043/,
    );
    expect(first.messages).toHaveLength(100);
    expect(first.continuation).toBeDefined();
    const next = first.continuation!;
    const budget = await sha256(`privacy:export-pages:${owner.account.id}`);
    await env.DB.prepare(
      "INSERT INTO rate_limits(key,count,reset_at) VALUES (?,600,unixepoch()+60)",
    )
      .bind(budget)
      .run();
    const throttled = await request(endpoint, "POST", next, owner);
    expect(throttled.status).toBe(429);
    expect(Number(throttled.headers.get("Retry-After"))).toBeGreaterThan(0);
    await env.DB.prepare("DELETE FROM rate_limits WHERE key = ?")
      .bind(budget)
      .run();
    expect((await request(endpoint, "POST", next, peer)).status).toBe(409);
    expect(
      (
        await request(
          endpoint,
          "POST",
          next,
          await login(owner.account.username),
        )
      ).status,
    ).toBe(409);
    expect(
      (
        await request(
          endpoint,
          "POST",
          { ...next, token: "1".repeat(64) },
          owner,
        )
      ).status,
    ).toBe(409);
    await env.DB.prepare(
      "INSERT INTO messages(conversation_id,sender_id,body,client_id) VALUES (?,?,'Sent later','later')",
    )
      .bind(conversationId, owner.account.id)
      .run();
    const second = (await (
      await request(endpoint, "POST", next, owner)
    ).json()) as ExportPage;
    expect(second).not.toHaveProperty("gameAccounts");
    expect(second.messages.map((message) => message.body)).toEqual([
      "Message 101",
      "Message 102",
    ]);
    expect(
      second.messages.every(
        (message) => message.conversation === first.messages[0].conversation,
      ),
    ).toBe(true);
    expect(second.continuation).toBeUndefined();
    await env.DB.prepare(
      "UPDATE account_export_grants SET expires_at = '2000-01-01T00:00:00.000Z'",
    ).run();
    expect((await request(endpoint, "POST", next, owner)).status).toBe(409);
    await request("/auth/logout", "POST", undefined, owner);
    expect((await request(endpoint, "POST", next, owner)).status).toBe(401);
    expect((await request(endpoint, "POST", credentials, owner)).status).toBe(
      401,
    );
    expect(
      await env.DB.prepare(
        "SELECT COUNT(*) AS n FROM account_export_grants",
      ).first("n"),
    ).toBe(0);
  });

  it("withholds linked accounts when the session is revoked before the first page", async () => {
    const owner = await register("ExportRevoked");
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO player_game_accounts
          (id, user_id, provider, game, lookup, external_id, display_name, source, synced_at)
         VALUES (?, ?, 'steam', 'cs2', 'entry', '76561198000000042', 'Entry', 'live', '2026-01-02T03:04:05.000Z')`,
      ).bind(crypto.randomUUID(), owner.account.id),
      env.DB.prepare(
        `CREATE TRIGGER revoke_export_session AFTER INSERT ON account_export_grants
         BEGIN DELETE FROM sessions WHERE token_hash = NEW.session_hash; END`,
      ),
    ]);
    const response = await request(endpoint, "POST", credentials, owner);
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
      error: { code: "EXPORT_EXPIRED" },
    });
  });

  it("requires a trusted origin, CSRF, live session and correct password", async () => {
    const owner = await register("GuardedPlayer");
    expect((await request(endpoint, "POST", credentials)).status).toBe(401);
    expect(
      (
        await request(endpoint, "POST", credentials, owner, {
          Origin: "https://example.net",
        })
      ).status,
    ).toBe(403);
    expect(
      (await request(endpoint, "POST", credentials, { ...owner, csrf: "" }))
        .status,
    ).toBe(403);
    expect(
      (await request(endpoint, "POST", { currentPassword: "wrong" }, owner))
        .status,
    ).toBe(401);
    expect(
      (
        await request(
          endpoint,
          "POST",
          { ...credentials, userId: crypto.randomUUID() },
          owner,
        )
      ).status,
    ).toBe(400);
    expect(
      await env.DB.prepare(
        "SELECT COUNT(*) AS n FROM account_export_grants",
      ).first("n"),
    ).toBe(0);
  });
});
