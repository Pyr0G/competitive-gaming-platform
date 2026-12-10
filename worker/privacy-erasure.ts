const batchSize = 500;
const pendingMessages = `SELECT id FROM messages
  WHERE conversation_id = ?1 AND sender_id = ?2 AND redacted = 0
  UNION ALL SELECT id FROM messages
  WHERE conversation_id = ?1 AND redacted = 0 AND client_id GLOB 'review:*'`;

export async function scrubErasedChatBatch(db: D1Database) {
  for (let batch = 0; batch < 4; batch++) {
    const job = await db
      .prepare(
        `SELECT work.*, EXISTS(SELECT 1 FROM unneeded_conversations WHERE id = work.conversation_id) AS closed
        FROM (
          SELECT conversation_id, NULL AS user_id FROM closed_chat_cleanup
          UNION ALL SELECT (
            SELECT conversation_id FROM conversation_reads WHERE user_id = a.user_id LIMIT 1
          ), a.user_id FROM chat_erasure_accounts a
          LIMIT 1
        ) work`,
      )
      .first<{
        conversation_id: string | null;
        user_id: string | null;
        closed: number;
      }>();
    if (!job) return;
    const chat = job.conversation_id;
    const owner = job.user_id;
    const statements = [];
    if (chat && job.closed) {
      statements.push(
        db
          .prepare(
            `DELETE FROM messages WHERE id IN (SELECT id FROM messages WHERE conversation_id = ?1 LIMIT ?2)
             AND EXISTS (SELECT 1 FROM unneeded_conversations WHERE id = ?1)`,
          )
          .bind(chat, batchSize),
        db
          .prepare(
            `DELETE FROM conversations WHERE id = ?1
             AND EXISTS (SELECT 1 FROM unneeded_conversations WHERE id = ?1)
             AND NOT EXISTS (SELECT 1 FROM messages WHERE conversation_id = ?1)`,
          )
          .bind(chat),
      );
    } else if (chat && owner) {
      statements.push(
        db
          .prepare(
            `UPDATE messages SET body = ' ', client_id = 'deleted:' || id, redacted = 1
             WHERE id IN (${pendingMessages} LIMIT ?3)`,
          )
          .bind(chat, owner, batchSize),
        db
          .prepare(
            `DELETE FROM conversation_reads WHERE conversation_id = ?1 AND user_id = ?2
             AND NOT EXISTS (${pendingMessages})`,
          )
          .bind(chat, owner),
      );
    } else if (chat) {
      statements.push(
        db
          .prepare("DELETE FROM closed_chat_cleanup WHERE conversation_id = ?")
          .bind(chat),
      );
    }
    if (owner) {
      statements.push(
        db
          .prepare(
            `DELETE FROM chat_erasure_accounts WHERE user_id = ?1
             AND NOT EXISTS (SELECT 1 FROM conversation_reads WHERE user_id = ?1)`,
          )
          .bind(owner),
      );
    }
    await db.batch(statements);
  }
}
