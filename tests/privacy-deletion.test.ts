import { env } from "cloudflare:workers";
import { applyD1Migrations, reset } from "cloudflare:test";
import { expect, it } from "vitest";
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

it("cleans stale legacy inbox addresses while preserving active registration mail and attributable notices", async () => {
  await reset();
  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS.slice(0, 22));
  const owner = await legacyPlayer("LegacyOwner");
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO account_email_challenges(token_hash, kind, email, email_key, expires_at) VALUES ('current', 'activation', 'signup@example.com', 'signup@example.com', unixepoch() + 86400)",
    ),
    env.DB.prepare(
      "INSERT INTO local_email_outbox(recipient, kind, subject, body) VALUES ('signup@example.com', 'activation', '', 'valid signup'), ('abandoned@example.com', 'activation', '', 'expired signup'), ('former@example.com', 'email-changed', '', 'former email'), ('used@example.com', 'confirm-email', '', 'consumed confirmation'), ('legacyowner@example.com', 'recovery', '', 'owned recovery')",
    ),
    env.DB.prepare(
      "INSERT INTO local_email_outbox(recipient, kind, subject, body, created_at) VALUES ('signup@example.com', 'activation', '', 'old signup', '2000-01-01T00:00:00.000Z')",
    ),
  ]);
  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS.slice(22));
  expect(
    (
      await env.DB.prepare(
        "SELECT body, user_id FROM local_email_outbox ORDER BY id",
      ).all()
    ).results,
  ).toEqual([
    { body: "valid signup", user_id: null },
    { body: "owned recovery", user_id: owner },
  ]);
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
