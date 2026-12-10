import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { purgeExpiredPrivacyData } from "../worker/privacy-retention";
import { legacyPlayer, login, request } from "./client";

describe("private account requests", () => {
  it("accepts requests without revealing accounts and keeps the operator queue private", async () => {
    const form = { kind: "deletion", replyEmail: "reply@example.com" };
    const post = () => request("/privacy/requests", "POST", form);
    expect((await post()).status).toBe(202);
    expect(await (await post()).json()).toEqual({ ok: true });
    expect(
      await env.DB.prepare("SELECT count(*) FROM privacy_requests").first(
        "count(*)",
      ),
    ).toBe(1);
    expect((await request("/privacy/requests")).status).toBe(404);
    expect(
      (
        await request("/privacy/requests", "POST", form, undefined, {
          Origin: "https://example.org",
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await request("/privacy/requests", "POST", {
          ...form,
          userId: "someone-else",
        })
      ).status,
    ).toBe(400);
    for (let i = 0; i < 3; i++) expect((await post()).status).toBe(202);
    expect((await post()).status).toBe(429);
  });
});

describe("moderation evidence retention", () => {
  it("removes a departed pair's history only after its last case expires", async () => {
    const first = await legacyPlayer("DepartingFirst");
    const second = await legacyPlayer("DepartingSecond");
    const third = await legacyPlayer("DepartingThird");
    const db = env.DB;
    const conversation = db.prepare(
      "INSERT INTO conversations(id,user_low,user_high) VALUES (?,?,?)",
    );
    await db.batch([
      conversation.bind("with-case", ...[first, second].sort()),
      conversation.bind("without-case", ...[first, third].sort()),
      db
        .prepare(
          `INSERT INTO messages(conversation_id,sender_id,body,client_id) VALUES
        ('with-case',?1,'Example evidence','reported'),
        ('without-case',?1,'Example message','ordinary')`,
        )
        .bind(first),
      db
        .prepare(
          `INSERT INTO reports(id,reporter_id,reported_user_id,conversation_id,message_id,reason,evidence_json)
        SELECT 'case',?,sender_id,conversation_id,id,'Example report','[]' FROM messages WHERE client_id='reported'`,
        )
        .bind(second),
    ]);
    const erase = db.prepare(
      "UPDATE users SET deleted_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?",
    );
    await erase.bind(first).run();
    expect(
      await db.prepare("SELECT count(*) FROM conversations").first("count(*)"),
    ).toBe(2);
    await db.batch([erase.bind(second), erase.bind(third)]);
    await purgeExpiredPrivacyData(db);
    expect(await db.prepare("SELECT id FROM conversations").raw()).toEqual([
      ["with-case"],
    ]);
    expect(
      await db.prepare("SELECT conversation_id FROM messages").raw(),
    ).toEqual([["with-case"]]);
    await db
      .prepare(
        "UPDATE reports SET status='resolved',resolved_at='2000-01-01T00:00:00.000Z' WHERE id='case'",
      )
      .run();
    await purgeExpiredPrivacyData(db);
    expect(await db.prepare("SELECT id FROM conversations").raw()).toEqual([]);
    expect(await db.prepare("SELECT id FROM messages").raw()).toEqual([]);
    expect(await db.prepare("PRAGMA foreign_key_check").raw()).toEqual([]);
  });

  it("drains more than one batch of expired evidence in a single scheduled run", async () => {
    const reporter = await legacyPlayer("BacklogReporter");
    const sender = await legacyPlayer("BacklogSender");
    const db = env.DB;
    await db.batch([
      db
        .prepare(
          "INSERT INTO conversations(id,user_low,user_high) VALUES ('backlog',?,?)",
        )
        .bind(...[reporter, sender].sort()),
      db
        .prepare(
          `WITH RECURSIVE seq(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM seq WHERE n<502)
        INSERT INTO messages(conversation_id,sender_id,body,client_id)
        SELECT 'backlog',?,'Example message',CAST(n AS TEXT) FROM seq`,
        )
        .bind(sender),
      db
        .prepare(
          `INSERT INTO reports(id,reporter_id,reported_user_id,conversation_id,message_id,reason,evidence_json,status,resolved_at)
        SELECT client_id,?,sender_id,conversation_id,id,'Example report','[]','resolved','2000-01-01T00:00:00.000Z'
        FROM messages WHERE conversation_id='backlog'`,
        )
        .bind(reporter),
      db.prepare(`INSERT INTO report_holds(report_id,reason,expires_at)
        VALUES ('1','Active dispute',strftime('%Y-%m-%dT%H:%M:%fZ','now','+1 day'))`),
      db.prepare(`INSERT INTO faceit_privacy_reservations(player_id,expires_at)
        SELECT id,'2000-01-01T00:00:00.000Z' FROM reports`),
      db
        .prepare(
          "UPDATE faceit_privacy_reservations SET sanction_user_id=? WHERE player_id='1'",
        )
        .bind(sender),
    ]);
    await purgeExpiredPrivacyData(db);
    expect(await db.prepare("SELECT id FROM reports").raw()).toEqual([["1"]]);
    expect(
      await db
        .prepare("SELECT player_id FROM faceit_privacy_reservations")
        .raw(),
    ).toEqual([["1"]]);
  });

  it("hides expired cases immediately and purges the snapshot, audit copy and elapsed hold", async () => {
    const a = await legacyPlayer("Reporter");
    const b = await legacyPlayer("Reported");
    const modId = await legacyPlayer("Moderator");
    await env.DB.prepare("UPDATE users SET is_admin=1 WHERE id=?")
      .bind(modId)
      .run();
    const mod = await login("Moderator");
    const db = env.DB;
    await db
      .prepare(
        "INSERT INTO conversations(id,user_low,user_high) VALUES ('thread',?,?)",
      )
      .bind(...[a, b].sort())
      .run();
    const cases = [
      ["expired", "resolved", "-91 days"],
      ["held", "resolved", "-100 days"],
      ["appealed", "open", "-120 days"],
      ["recent", "resolved", "-89 days"],
    ];
    for (const [id, status, age] of cases) {
      await db.batch([
        db
          .prepare(
            "INSERT INTO messages(conversation_id,sender_id,body,client_id) VALUES ('thread',?,'Private snapshot',?)",
          )
          .bind(b, id),
        db
          .prepare(
            `INSERT INTO reports(id,reporter_id,reported_user_id,conversation_id,message_id,reason,evidence_json,status,resolved_at)
          VALUES (?,?,?,'thread',(SELECT id FROM messages WHERE client_id=?),'Private reason','[]',?,strftime('%Y-%m-%dT%H:%M:%fZ','now',?))`,
          )
          .bind(id, a, b, id, status, age),
        db
          .prepare(
            "INSERT INTO admin_actions(actor_id,target_user_id,report_id,action,reason) VALUES (?,?,?,'resolve_report',?)",
          )
          .bind(modId, b, id, `private decision ${id}`),
      ]);
    }
    await db
      .prepare(
        `INSERT INTO report_holds(report_id,reason,expires_at) VALUES ('held','Pending dispute',strftime('%Y-%m-%dT%H:%M:%fZ','now','+10 days'))`,
      )
      .run();
    const resolved = await (
      await request("/admin/reports?status=resolved", "GET", undefined, mod)
    ).text();
    expect(resolved).toContain('"held"');
    expect(resolved).toContain('"recent"');
    expect(resolved).not.toContain('"expired"');
    const actions = await (
      await request("/admin/actions", "GET", undefined, mod)
    ).text();
    expect(actions).not.toContain("private decision expired");
    expect(actions).toContain("private decision held");
    await purgeExpiredPrivacyData(db);
    expect(
      await db.prepare("SELECT count(*) FROM reports").first("count(*)"),
    ).toBe(3);
    expect(
      await db
        .prepare("SELECT count(*) FROM admin_actions WHERE report_id='expired'")
        .first("count(*)"),
    ).toBe(0);
    await db
      .prepare(
        `UPDATE report_holds SET reviewed_at=strftime('%Y-%m-%dT%H:%M:%fZ','now','-12 days'), expires_at=strftime('%Y-%m-%dT%H:%M:%fZ','now','-1 day')`,
      )
      .run();
    await purgeExpiredPrivacyData(db);
    expect(
      await db.prepare("SELECT count(*) FROM report_holds").first("count(*)"),
    ).toBe(0);
    expect(
      (await db.prepare("SELECT id FROM reports ORDER BY id").raw()).flat(),
    ).toEqual(["appealed", "recent"]);
  });
});
