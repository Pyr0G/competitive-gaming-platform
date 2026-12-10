import { env } from "cloudflare:workers";
import { applyD1Migrations, reset } from "cloudflare:test";
import { expect, it } from "vitest";
import { sha256 } from "../worker/core";
import { scrubErasedChatBatch } from "../worker/privacy-erasure";
import type { Message, SyncResponse } from "../shared/contracts";
import {
  emailToken,
  legacyPlayer,
  login,
  password,
  register,
  request,
  type Client,
} from "./client";

it("discards ambiguous legacy mail and preserves usable pending registration links", async () => {
  await reset();
  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS.slice(0, 22));
  const owner = await legacyPlayer("LegacyOwner");
  const pendingAddress = "signup@example.com";
  const token = "c".repeat(64);
  const activationBody = `Open http://127.0.0.1/activate#token=${token}`;
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO sessions(token_hash, csrf_token, user_id, expires_at) VALUES ('session', 'csrf', ?, strftime('%Y-%m-%dT%H:%M:%fZ','now','+1 hour'))",
    ).bind(owner),
    env.DB.prepare(
      "INSERT INTO account_email_challenges(token_hash,kind,email,email_key,user_id,session_hash,expires_at) VALUES ('current-confirmation','confirm-email','shared@example.com','shared@example.com',?,'session',unixepoch()+1800)",
    ).bind(owner),
    env.DB.prepare(
      "INSERT INTO account_email_challenges(token_hash,kind,email,email_key,expires_at) VALUES (?1, 'activation', ?2, ?2, unixepoch()+86400)",
    ).bind(await sha256(token), pendingAddress),
    env.DB.prepare(
      "INSERT INTO local_email_outbox(recipient,kind,subject,body) VALUES (?, 'activation', '', ?)",
    ).bind(pendingAddress, activationBody),
    env.DB.prepare(
      `INSERT INTO local_email_outbox(recipient,kind,subject,body) VALUES
       ('abandoned@example.com','activation','','expired signup'),
       ('shared@example.com','confirm-email','','confirmation naming a former requester'),
       ('shared@example.com','confirm-email','','current confirmation'),
       ('legacyowner@example.com','email-changed','','notice for former account at this address'),
       ('legacyowner@example.com','recovery','','recovery at a reused address')`,
    ),
    env.DB.prepare(
      "INSERT INTO local_email_outbox(recipient,kind,subject,body,created_at) VALUES (?, 'activation', '', 'old signup', '2000-01-01T00:00:00.000Z')",
    ).bind(pendingAddress),
  ]);
  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS.slice(22));
  expect(
    (await env.DB.prepare("SELECT body, user_id FROM local_email_outbox").all())
      .results,
  ).toEqual([{ body: activationBody, user_id: null }]);
  const signup = await request("/auth/register", "POST", {
    username: "PendingSignup",
    email: pendingAddress,
    password,
    passwordConfirmation: password,
    token: await emailToken(pendingAddress, "activation"),
  });
  expect(signup.status).toBe(201);
});

const endpoint = "/account/privacy/delete";
const confirmation = { currentPassword: password, confirm: true };

async function send(client: Client, conversationId: string, body: string) {
  const response = await request(
    `/conversations/${conversationId}/messages`,
    "POST",
    {
      clientId: crypto.randomUUID(),
      body,
    },
    client,
  );
  expect(response.status).toBe(200);
  return ((await response.json()) as { message: Message }).message;
}

it("requires fresh credentials and explicit confirmation, revokes sessions and tokens, and releases account identifiers", async () => {
  const player = await register("PrivacyOwner");
  const secondSession = await login(player.account.email);
  const oldId = player.account.id;
  const recovery = await request("/auth/recovery/request", "POST", {
    email: player.account.email,
  });
  expect(recovery.status).toBe(202);
  const token = await emailToken(player.account.email, "recovery");
  const alternative = "proposed@example.com";
  expect(
    (
      await request(
        "/account/email/request",
        "POST",
        { email: alternative, currentPassword: password },
        player,
      )
    ).status,
  ).toBe(202);
  expect((await request(endpoint, "POST", confirmation)).status).toBe(401);
  expect(
    (await request(endpoint, "POST", confirmation, { ...player, csrf: "" }))
      .status,
  ).toBe(403);
  expect(
    (await request(endpoint, "POST", { currentPassword: password }, player))
      .status,
  ).toBe(400);
  expect(
    (
      await request(
        endpoint,
        "POST",
        { ...confirmation, currentPassword: "wrong" },
        player,
      )
    ).status,
  ).toBe(401);
  expect((await request("/players/" + oldId)).status).toBe(200);

  const attempts = await Promise.all(
    [player, secondSession].map((client) =>
      request(endpoint, "POST", confirmation, client),
    ),
  );
  expect(attempts.map((result) => result.status).sort()).toEqual([204, 401]);
  expect(
    attempts.find((result) => result.status === 204)?.headers.get("set-cookie"),
  ).toContain("Max-Age=0");
  expect((await request("/players/" + oldId)).status).toBe(404);
  expect(
    await (await request("/auth/me", "GET", undefined, secondSession)).json(),
  ).toMatchObject({ account: null });
  expect(
    (
      await request("/auth/recovery/confirm", "POST", {
        token,
        password,
        passwordConfirmation: password,
      })
    ).status,
  ).toBe(400);
  expect(
    (
      await request("/auth/login", "POST", {
        identifier: player.account.email,
        password,
      })
    ).status,
  ).toBe(401);
  expect(
    await env.DB.prepare(
      "SELECT email, username, password_hash, game_role, email_verified_at FROM users WHERE id = ?",
    )
      .bind(oldId)
      .first(),
  ).toEqual({
    email: "",
    username: "Deleted player",
    password_hash: "",
    game_role: null,
    email_verified_at: null,
  });
  expect(
    await env.DB.prepare("SELECT COUNT(*) AS n FROM sessions WHERE user_id = ?")
      .bind(oldId)
      .first("n"),
  ).toBe(0);
  expect(
    await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM local_email_outbox WHERE recipient IN (?, ?)",
    )
      .bind(player.account.email, alternative)
      .first("n"),
  ).toBe(0);
  expect((await register(player.account.username)).account.id).not.toBe(oldId);
});

it("redacts chat history and notifications, keeps peer-authored messages and the existing private report, and rejects new writes", async () => {
  const player = await register("DepartingPlayer");
  const peer = await register("OtherParticipant");
  const outsider = await register("UnrelatedPlayer");
  const conversation = await request(
    "/conversations",
    "POST",
    { playerId: peer.account.id },
    player,
  );
  const { conversationId } = (await conversation.json()) as {
    conversationId: string;
  };
  const path = `/conversations/${conversationId}/messages`;
  const own = await send(
    peer,
    conversationId,
    "A message saved by the remaining player",
  );
  const removed = await send(
    player,
    conversationId,
    "Content to erase from chat",
  );
  const report = { messageId: removed.id, reason: "Synthetic evidence report" };
  expect((await request("/reports", "POST", report, peer)).status).toBe(201);
  const before = (await (
    await request("/sync", "GET", undefined, peer)
  ).json()) as SyncResponse;

  expect((await request(endpoint, "POST", confirmation, player)).status).toBe(
    204,
  );
  const inbox = (await (
    await request(
      `/sync?conversationId=${conversationId}`,
      "GET",
      undefined,
      peer,
    )
  ).json()) as SyncResponse;
  expect(inbox.messages).toEqual([
    own,
    {
      ...removed,
      senderId: conversationId,
      clientId: "",
      body: "",
      deleted: true,
    },
  ]);
  expect(inbox.privacyRevision).toBe(before.privacyRevision + 1);
  expect(inbox.unreadCount).toBe(before.unreadCount);
  expect(
    (await (
      await request("/sync", "GET", undefined, outsider)
    ).json()) as SyncResponse,
  ).toMatchObject({ privacyRevision: 0 });
  expect(inbox.conversations[0]).toMatchObject({
    playerDeleted: true,
    unavailable: true,
    player: { id: conversationId, username: "Deleted player" },
    lastMessage: inbox.messages[1],
  });
  const notifications = await (
    await request("/conversations/unread", "GET", undefined, peer)
  ).json();
  expect(notifications).toMatchObject({
    conversations: [{ id: conversationId, playerDeleted: true, preview: null }],
  });
  expect(JSON.stringify(inbox)).not.toContain(player.account.id);
  expect(JSON.stringify(inbox)).not.toContain(removed.body);
  expect(
    await (await request(path, "GET", undefined, peer)).json(),
  ).toMatchObject({ messages: inbox.messages });
  expect((await request(path, "GET", undefined, outsider)).status).toBe(404);
  expect(
    (
      await request(
        path,
        "POST",
        { clientId: crypto.randomUUID(), body: "Cannot send" },
        peer,
      )
    ).status,
  ).toBe(403);
  expect((await request("/reports", "POST", report, peer)).status).toBe(404);
  expect(
    await env.DB.prepare(
      "SELECT evidence_json FROM reports WHERE message_id = ?",
    )
      .bind(removed.id)
      .first("evidence_json"),
  ).toContain(removed.body);
  await env.DB.prepare("UPDATE users SET is_admin = 1 WHERE id = ?")
    .bind(outsider.account.id)
    .run();
  expect(
    await (
      await request("/admin/users?q=deleted", "GET", undefined, outsider)
    ).json(),
  ).toMatchObject({ users: [] });
  expect(
    await (
      await request("/search?q=deleted", "GET", undefined, outsider)
    ).json(),
  ).toMatchObject({ players: [] });
});

it("hides a large chat immediately and resumes physical erasure across scheduled calls", async () => {
  const author = await legacyPlayer("ErasedAuthor");
  const peer = await legacyPlayer("RemainingPeer");
  const db = env.DB;
  const erase = db.prepare(
    "UPDATE users SET deleted_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?",
  );
  await db.batch([
    db
      .prepare(
        "INSERT INTO conversations(id,user_low,user_high) VALUES ('large',?,?)",
      )
      .bind(...[author, peer].sort()),
    db
      .prepare(
        `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i < 2003)
      INSERT INTO messages(conversation_id,sender_id,body,client_id)
      SELECT 'large',?,'Private body',CAST(i AS TEXT) FROM n`,
      )
      .bind(author),
    db
      .prepare(
        `INSERT INTO messages(conversation_id,sender_id,body,client_id) VALUES
      ('large',?1,'Private notice','review:notice'), ('large',?1,'Keep this reply','reply')`,
      )
      .bind(peer),
    erase.bind(author),
  ]);
  const remaining = () =>
    db
      .prepare(
        "SELECT COUNT(*) AS n FROM messages WHERE sender_id = ? AND redacted = 0",
      )
      .bind(author)
      .first<number>("n");
  expect(await remaining()).toBe(2003);
  expect(
    await db
      .prepare(
        "SELECT COUNT(*) AS n FROM privacy_export_messages WHERE owner_id = ?",
      )
      .bind(author)
      .first("n"),
  ).toBe(0);
  expect(
    await db
      .prepare(
        "SELECT body,client_id FROM privacy_chat_messages WHERE conversation_id = 'large' AND redacted = 0",
      )
      .raw(),
  ).toEqual([["Keep this reply", "reply"]]);
  await scrubErasedChatBatch(db);
  const backlog = await remaining();
  expect(backlog).toBeGreaterThan(0);
  expect(backlog).toBeLessThan(2003);
  await scrubErasedChatBatch(db);
  expect(await remaining()).toBe(0);
  expect(
    await db
      .prepare("SELECT body,client_id FROM messages WHERE redacted = 0")
      .raw(),
  ).toEqual([["Keep this reply", "reply"]]);
  expect(
    await db
      .prepare(
        "SELECT id FROM messages WHERE redacted = 1 AND (body <> ' ' OR client_id <> 'deleted:' || id)",
      )
      .raw(),
  ).toEqual([]);
  await erase.bind(peer).run();
  const physicalCount = () =>
    db.prepare("SELECT COUNT(*) AS n FROM messages").first<number>("n");
  expect(await physicalCount()).toBe(2005);
  await scrubErasedChatBatch(db);
  expect(await physicalCount()).toBeGreaterThan(0);
  await scrubErasedChatBatch(db);
  expect(await physicalCount()).toBe(0);
  expect(await db.prepare("SELECT id FROM conversations").raw()).toEqual([]);
  expect(
    await db.prepare("SELECT user_id FROM chat_erasure_accounts").raw(),
  ).toEqual([]);
});

it("invalidates only affected inboxes while a high-fanout deletion advances in batches", async () => {
  const author = await legacyPlayer("ManyChatAuthor");
  const viewer = await register("InterestedReader");
  const unrelated = await register("OtherReader");
  const db = env.DB;
  await db.batch([
    db.prepare(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i < 34)
      INSERT INTO users(id,username,username_key,email,email_key,password_hash)
      SELECT 'peer-'||i,'Member'||i,'member'||i,'peer'||i||'@example.com',
             'peer'||i||'@example.com','disabled' FROM n`),
    db
      .prepare(
        `INSERT INTO conversations(id,user_low,user_high)
      SELECT 'thread-'||id,min(?1,id),max(?1,id) FROM users WHERE id GLOB 'peer-*' OR id = ?2`,
      )
      .bind(author, viewer.account.id),
    db
      .prepare(
        "UPDATE users SET deleted_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?",
      )
      .bind(author),
  ]);
  const revision = async (client: Client) =>
    (
      (await (
        await request("/sync", "GET", undefined, client)
      ).json()) as SyncResponse
    ).privacyRevision;
  const stored = () =>
    db
      .prepare("SELECT sum(chat_privacy_revision) AS n FROM users")
      .first<number>("n");
  expect(await stored()).toBe(0);
  expect(await revision(viewer)).toBe(1);
  expect(await revision(unrelated)).toBe(0);
  await scrubErasedChatBatch(db);
  expect(await stored()).toBe(4);
  expect(await revision(viewer)).toBe(1);
  for (let i = 0; i < 8; i++) await scrubErasedChatBatch(db);
  expect(await stored()).toBe(35);
  expect(await revision(viewer)).toBe(1);
  expect(await revision(unrelated)).toBe(0);
  expect(
    await db.prepare("SELECT user_id FROM chat_erasure_accounts").raw(),
  ).toEqual([]);
});

it("upgrades retained bylines from an existing database without rewriting live or erased users", async () => {
  await reset();
  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS.slice(0, 28));
  const owner = await legacyPlayer("ArchivedAuthor");
  const live = await legacyPlayer("CurrentAuthor");
  await env.DB.prepare(
    "UPDATE users SET deleted_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?",
  )
    .bind(owner)
    .run();
  const postId = crypto.randomUUID();
  await env.DB.prepare(
    "INSERT INTO posts(id,author_id,title,body) VALUES (?, ?, 'Archive', 'First article')",
  )
    .bind(postId, owner)
    .run();
  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS.slice(28));
  expect(await (await request("/posts/" + postId)).json()).toMatchObject({
    post: { authorUsername: "" },
  });
  expect(
    await env.DB.prepare(
      "SELECT username FROM retained_player_names WHERE id = ?",
    )
      .bind(live)
      .first("username"),
  ).toBe("CurrentAuthor");
});
