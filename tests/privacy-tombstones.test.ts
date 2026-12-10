import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { purgeExpiredAccountTombstones } from "../worker/privacy-tombstones";

describe("deleted-account retention", () => {
  const db = env.DB;

  it("expires only old, unreferenced accounts and revisits released references", async () => {
    await db.batch([
      db.prepare(`INSERT INTO users(id,username,username_key,email,email_key,password_hash)
        SELECT value,value,value,'',value,'' FROM json_each(
          '["active","chat","post","recent","sanction","unused"]')`),
      db.prepare(
        "INSERT INTO conversations(id,user_low,user_high) VALUES ('thread','active','chat')",
      ),
      db.prepare(
        "INSERT INTO posts(id,author_id,title,body) VALUES ('update','post','Example','Example')",
      ),
      db.prepare(`INSERT INTO faceit_privacy_reservations(player_id,expires_at,sanction_user_id)
        VALUES ('example-player','2000-01-01T00:00:00.000Z','sanction')`),
      db.prepare(`UPDATE users SET deleted_at = strftime('%Y-%m-%dT%H:%M:%fZ','now',
        CASE WHEN id = 'recent' THEN '-29 days' ELSE '-31 days' END) WHERE id <> 'active'`),
    ]);

    await purgeExpiredAccountTombstones(db);
    const remaining = () =>
      db.prepare("SELECT id FROM users ORDER BY id").raw();
    expect(await remaining()).toEqual([
      ["active"],
      ["chat"],
      ["post"],
      ["recent"],
      ["sanction"],
    ]);

    await db.batch([
      db.prepare(`UPDATE users SET tombstone_retry_at=strftime('%Y-%m-%dT%H:%M:%fZ','now','-1 hour')
        WHERE id IN ('chat','post','sanction')`),
      db.prepare("DELETE FROM conversations WHERE id='thread'"),
      db.prepare("DELETE FROM posts WHERE id='update'"),
      db.prepare(
        "UPDATE faceit_privacy_reservations SET sanction_user_id=NULL",
      ),
    ]);
    expect(await remaining()).toHaveLength(5);
    await purgeExpiredAccountTombstones(db);
    expect(await remaining()).toEqual([["active"], ["recent"]]);
    expect(await db.prepare("PRAGMA foreign_key_check").raw()).toEqual([]);
  });

  it("advances past a full batch of retained records to later eligible accounts", async () => {
    await db.batch([
      db.prepare(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<101)
        INSERT INTO users(id,username,username_key,email,email_key,password_hash,deleted_at)
        SELECT printf('p%03d',i),'Deleted player',printf('deleted:p%03d',i),'',printf('deleted:p%03d',i),
          '','2000-01-01T00:00:00.000Z' FROM n`),
      db.prepare(`INSERT INTO posts(id,author_id,title,body)
        SELECT id,id,'Example','Example' FROM users WHERE id <> 'p101'`),
    ]);
    await purgeExpiredAccountTombstones(db);
    expect(await db.prepare("SELECT COUNT(*) AS n FROM users").first("n")).toBe(
      101,
    );
    await purgeExpiredAccountTombstones(db);
    expect(await db.prepare("SELECT COUNT(*) AS n FROM users").first("n")).toBe(
      100,
    );
    expect(
      await db.prepare("SELECT id FROM users WHERE id='p101'").first(),
    ).toBeNull();
  });
});
