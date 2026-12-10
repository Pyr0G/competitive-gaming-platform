export async function purgeExpiredAccountTombstones(db: D1Database) {
  const { results } = await db
    .prepare(
      `SELECT id FROM account_tombstone_schedule
       WHERE due_at <= strftime('%Y-%m-%dT%H:%M:%fZ','now')
       ORDER BY due_at, id LIMIT 100`,
    )
    .all<{ id: string }>();
  if (!results.length) return;
  const ids = JSON.stringify(results.map((row) => row.id));
  await db.batch([
    db
      .prepare(
        `DELETE FROM users WHERE id IN (SELECT id FROM unreferenced_account_tombstones
           WHERE id IN (SELECT value FROM json_each(?)))`,
      )
      .bind(ids),
    db
      .prepare(
        `UPDATE users SET tombstone_retry_at = strftime('%Y-%m-%dT%H:%M:%fZ','now','+1 hour')
         WHERE id IN (SELECT value FROM json_each(?)) AND deleted_at IS NOT NULL`,
      )
      .bind(ids),
  ]);
}
