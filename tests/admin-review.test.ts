import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import type { SyncResponse } from "../shared/contracts";
import { register, request, type Client } from "./client";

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

function sendReview(admin: Client, player: Client, timestamp = meetingAt) {
  return request(
    `/admin/users/${player.account.id}/review`,
    "POST",
    { meetingAt: timestamp, message },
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
    const notice = `CGP review notice for ${player.account.username}. Meeting (UTC): ${canonicalTime}. ${message}`;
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
      const response = await sendReview(admin, player, timestamp);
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

    expect((await sendReview(admin, player)).status).toBe(500);
    expect(await reviewCounts()).toEqual({
      reviews: 0,
      audit: 0,
      conversations: 0,
      messages: 0,
    });
  });
});
