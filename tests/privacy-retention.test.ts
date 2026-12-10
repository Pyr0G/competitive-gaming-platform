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
