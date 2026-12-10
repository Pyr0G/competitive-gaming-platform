import { applyD1Migrations, reset } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import type { SyncResponse } from "../shared/contracts";
import { legacyPlayer, login, register, request, type Client } from "./client";

const meetingAt = "2040-06-15T13:40Z";
const message = "Please join the scheduled review.";

async function reviewParticipants() {
  const admin = await register("ReviewAdmin");
  const player = await register("ReviewPlayer");
  await env.DB.prepare("UPDATE users SET is_admin = 1 WHERE id = ?")
    .bind(admin.account.id)
    .run();
  return { admin, player };
}

function sendReview(
  admin: Client,
  player: Client,
  overrides: Partial<{
    requestId: string;
    meetingAt: string;
    message: string;
  }> = {},
) {
  return request(
    `/admin/users/${player.account.id}/review`,
    "POST",
    { requestId: crypto.randomUUID(), meetingAt, message, ...overrides },
    admin,
  );
}

async function reviewCounts() {
  return env.DB.prepare(
    `SELECT (SELECT COUNT(*) FROM player_reviews) AS reviews,
            (SELECT COUNT(*) FROM admin_actions) AS audit,
            (SELECT COUNT(*) FROM conversations) AS conversations,
            (SELECT COUNT(*) FROM messages) AS messages`,
  ).first();
}

describe("administrator review notices", () => {
  it("stores the canonical UTC time and delivers a private notice with an audit entry", async () => {
    const { admin, player } = await reviewParticipants();
    const response = await sendReview(admin, player);
    expect(response.status).toBe(200);
    const { reviewId } = (await response.json()) as { reviewId: string };

    const stored = await env.DB.prepare(
      "SELECT actor_id, target_user_id, meeting_at, message FROM player_reviews WHERE id = ?",
    )
      .bind(reviewId)
      .first();
    const canonicalTime = "2040-06-15T13:40:00.000Z";
    expect(stored).toEqual({
      actor_id: admin.account.id,
      target_user_id: player.account.id,
      meeting_at: canonicalTime,
      message,
    });

    const sync = await request("/sync", "GET", undefined, player);
    expect(sync.status).toBe(200);
    const { conversations, unreadCount } = (await sync.json()) as SyncResponse;
    const formattedTime = new Intl.DateTimeFormat("en-GB", {
      dateStyle: "medium",
      timeStyle: "medium",
      timeZone: "UTC",
    }).format(new Date(canonicalTime));
    const notice = `CGP review notice for ${player.account.username}. Meeting (UTC): ${formattedTime}. ${message}`;
    expect(unreadCount).toBe(1);
    expect(conversations).toHaveLength(1);
    expect(conversations[0].lastMessage).toMatchObject({
      senderId: admin.account.id,
      body: notice,
    });

    const audit = await env.DB.prepare(
      "SELECT actor_id, target_user_id, action, reason FROM admin_actions",
    ).first();
    expect(audit).toEqual({
      actor_id: admin.account.id,
      target_user_id: player.account.id,
      action: "review_notice",
      reason: notice,
    });
  });

  it("rejects malformed, impossible and non-UTC meeting times", async () => {
    const { admin, player } = await reviewParticipants();
    for (const timestamp of [
      "Unknown time",
      "2040-06-31T13:40Z",
      "2040-06-15T13:40",
      "2040-06-15T13:40+02:00",
    ]) {
      const response = await sendReview(admin, player, {
        meetingAt: timestamp,
      });
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({
        error: { code: "INVALID_INPUT" },
      });
    }
    expect(await reviewCounts()).toEqual({
      reviews: 0,
      audit: 0,
      conversations: 0,
      messages: 0,
    });
  });

  it("rejects messages outside the Unicode bounds or with malformed text before writing", async () => {
    const { admin, player } = await reviewParticipants();
    for (const raw of [
      "ab",
      "  😀😀  ",
      "ok\0 then hidden",
      "valid prefix\0",
      "example\uD800",
      "a".repeat(801),
      "😀".repeat(801),
      ` ${"a".repeat(800)}`,
    ]) {
      const response = await sendReview(admin, player, { message: raw });
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({
        error: { code: "INVALID_INPUT" },
      });
    }
    expect(await reviewCounts()).toEqual({
      reviews: 0,
      audit: 0,
      conversations: 0,
      messages: 0,
    });
  });

  it("preserves valid messages at both Unicode length boundaries", async () => {
    const { admin, player } = await reviewParticipants();
    for (const raw of ["  😀é🎮\n", "😀".repeat(800)]) {
      const response = await sendReview(admin, player, { message: raw });
      expect(response.status).toBe(200);
      const { reviewId } = (await response.json()) as { reviewId: string };
      const stored = await env.DB.prepare(
        "SELECT message FROM player_reviews WHERE id = ?",
      )
        .bind(reviewId)
        .first();
      expect(stored).toEqual({ message: raw });
      const delivered = await env.DB.prepare(
        "SELECT body FROM messages WHERE client_id = ?",
      )
        .bind(`review:${reviewId}`)
        .first<{ body: string }>();
      expect(delivered?.body.endsWith(` ${raw}`)).toBe(true);
      const audit = await env.DB.prepare(
        "SELECT reason FROM admin_actions ORDER BY id DESC LIMIT 1",
      ).first();
      expect(audit).toEqual({ reason: delivered?.body });
    }
  });

  it("returns the original result for concurrent and later matching requests", async () => {
    const { admin, player } = await reviewParticipants();
    const requestId = crypto.randomUUID();
    const results = await Promise.all(
      Array.from({ length: 4 }, () => sendReview(admin, player, { requestId })),
    );
    const first = await results[0].clone().json();
    for (const result of results) {
      expect(result.status).toBe(200);
      expect(await result.json()).toEqual(first);
    }
    const equivalent = await sendReview(admin, player, {
      requestId,
      meetingAt: "2040-06-15T13:40:00.000Z",
    });
    expect(equivalent.status).toBe(200);
    expect(await equivalent.json()).toEqual(first);

    for (const changes of [
      { message: `${message} ` },
      { meetingAt: "2040-06-15T13:41Z" },
    ]) {
      const different = await sendReview(admin, player, {
        requestId,
        ...changes,
      });
      expect(different.status).toBe(409);
      expect(await different.json()).toEqual({ error: { code: "CONFLICT" } });
    }
    const otherPlayer = await register("OtherReviewPlayer");
    expect((await sendReview(admin, otherPlayer, { requestId })).status).toBe(
      409,
    );
    expect(await reviewCounts()).toEqual({
      reviews: 1,
      audit: 1,
      conversations: 1,
      messages: 1,
    });

    const otherAdmin = await register("OtherReviewAdmin");
    await env.DB.prepare("UPDATE users SET is_admin = 1 WHERE id = ?")
      .bind(otherAdmin.account.id)
      .run();
    const independent = await sendReview(otherAdmin, player, { requestId });
    expect(independent.status).toBe(200);
    expect(await independent.json()).not.toEqual(first);
  });

  it("uses the recipient's language and preserves the moderator message verbatim", async () => {
    const { admin, player } = await reviewParticipants();
    await env.DB.prepare(
      "UPDATE users SET language = 'pl', locale = 'pl-PL', time_zone = 'Europe/Warsaw' WHERE id = ?",
    )
      .bind(player.account.id)
      .run();
    const raw = "  Przykładowa treść.\nDrugi wiersz.  ";
    const response = await sendReview(admin, player, { message: raw });
    expect(response.status).toBe(200);
    const stored = await env.DB.prepare(
      "SELECT message FROM player_reviews",
    ).first();
    expect(stored).toEqual({ message: raw });
    const formattedTime = new Intl.DateTimeFormat("pl-PL", {
      dateStyle: "medium",
      timeStyle: "medium",
      timeZone: "UTC",
    }).format(new Date(meetingAt));
    const expected = `Powiadomienie CGP o weryfikacji gracza ${player.account.username}. Termin spotkania (UTC): ${formattedTime}. ${raw}`;
    const delivered = await env.DB.prepare("SELECT body FROM messages").first();
    expect(delivered).toEqual({ body: expected });
    const audit = await env.DB.prepare(
      "SELECT reason FROM admin_actions",
    ).first();
    expect(audit).toEqual({ reason: expected });
  });

  it("adds request IDs without rewriting pre-existing reviews or their audit rows", async () => {
    const requestMigrationIndex = env.TEST_MIGRATIONS.findIndex(
      ({ name }) => name === "0010_review_notice_requests.sql",
    );
    expect(requestMigrationIndex).toBeGreaterThan(0);
    await reset();
    await applyD1Migrations(
      env.DB,
      env.TEST_MIGRATIONS.slice(0, requestMigrationIndex),
    );
    const adminId = await legacyPlayer("ReviewAdmin");
    const playerId = await legacyPlayer("ReviewPlayer");
    const oldId = crypto.randomUUID();
    const canonicalTime = "2040-06-15T13:40:00.000Z";
    await env.DB.batch([
      env.DB.prepare("UPDATE users SET is_admin = 1 WHERE id = ?").bind(
        adminId,
      ),
      env.DB.prepare(
        "INSERT INTO player_reviews (id, actor_id, target_user_id, meeting_at, message) VALUES (?, ?, ?, ?, ?)",
      ).bind(oldId, adminId, playerId, canonicalTime, message),
      env.DB.prepare(
        "INSERT INTO admin_actions (actor_id, target_user_id, action, reason) VALUES (?, ?, 'review_notice', ?)",
      ).bind(adminId, playerId, message),
    ]);
    await applyD1Migrations(env.DB, [
      env.TEST_MIGRATIONS[requestMigrationIndex],
    ]);

    const legacy = await env.DB.prepare(
      "SELECT id, request_id, meeting_at, message FROM player_reviews WHERE id = ?",
    )
      .bind(oldId)
      .first();
    expect(legacy).toEqual({
      id: oldId,
      request_id: null,
      meeting_at: canonicalTime,
      message,
    });
    const audit = await env.DB.prepare(
      "SELECT action, reason FROM admin_actions",
    ).first();
    expect(audit).toEqual({ action: "review_notice", reason: message });
    await applyD1Migrations(
      env.DB,
      env.TEST_MIGRATIONS.slice(requestMigrationIndex + 1),
    );
    const admin = await login("ReviewAdmin");
    const player = await login("ReviewPlayer");
    const newer = await sendReview(admin, player);
    expect(newer.status).toBe(200);
    expect(await newer.json()).not.toEqual({ ok: true, reviewId: oldId });
  });

  it.each([false, true])(
    "respects blocks from either participant with existing conversation %s",
    async (existingConversation) => {
      const { admin, player } = await reviewParticipants();
      if (existingConversation) {
        const opened = await request(
          "/conversations",
          "POST",
          { playerId: player.account.id },
          admin,
        );
        expect(opened.status).toBe(200);
      }

      for (const [blocker, blocked] of [
        [admin, player],
        [player, admin],
      ]) {
        const blockPath = `/blocks/${blocked.account.id}`;
        expect(
          (await request(blockPath, "PUT", undefined, blocker)).status,
        ).toBe(200);
        const response = await sendReview(admin, player);
        expect(response.status).toBe(403);
        expect(await response.json()).toEqual({
          error: { code: "UNAVAILABLE" },
        });
        expect(
          (await request(blockPath, "DELETE", undefined, blocker)).status,
        ).toBe(200);
      }

      expect(await reviewCounts()).toEqual({
        reviews: 0,
        audit: 0,
        conversations: existingConversation ? 1 : 0,
        messages: 0,
      });
    },
  );

  it("rolls back the review and message if writing to the audit trail fails", async () => {
    const { admin, player } = await reviewParticipants();
    await env.DB.prepare(
      `CREATE TRIGGER reject_review_audit BEFORE INSERT ON admin_actions
       BEGIN SELECT RAISE(ABORT, 'Synthetic audit failure'); END`,
    ).run();

    const requestId = crypto.randomUUID();
    expect((await sendReview(admin, player, { requestId })).status).toBe(500);
    expect(await reviewCounts()).toEqual({
      reviews: 0,
      audit: 0,
      conversations: 0,
      messages: 0,
    });
    await env.DB.prepare("DROP TRIGGER reject_review_audit").run();
    expect((await sendReview(admin, player, { requestId })).status).toBe(200);
  });
});
