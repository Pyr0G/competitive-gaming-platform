DROP TRIGGER erase_account;
DROP TRIGGER erase_departed_conversations;
DROP TRIGGER erase_released_conversation;
DROP TRIGGER conversation_inbox_removed;

CREATE TABLE chat_erasure_accounts (
  user_id TEXT PRIMARY KEY NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  pending_revisions INTEGER NOT NULL CHECK (pending_revisions IN (0, 1))
);
CREATE INDEX chat_erasure_pending_revisions ON chat_erasure_accounts(user_id) WHERE pending_revisions = 1;

CREATE TABLE closed_chat_cleanup (
  conversation_id TEXT PRIMARY KEY NOT NULL REFERENCES conversations(id) ON DELETE CASCADE
);

CREATE INDEX messages_pending_sender ON messages(conversation_id, sender_id) WHERE redacted = 0;
CREATE INDEX messages_pending_notices ON messages(conversation_id) WHERE redacted = 0 AND client_id GLOB 'review:*';

CREATE TRIGGER conversation_inbox_removed AFTER DELETE ON conversation_reads
BEGIN
  UPDATE users SET unread_count = unread_count - OLD.unread_count
  WHERE id = OLD.user_id AND deleted_at IS NULL;
  UPDATE users SET chat_privacy_revision = chat_privacy_revision + 1
  WHERE deleted_at IS NULL AND id = (
    SELECT CASE WHEN c.user_low = OLD.user_id THEN c.user_high ELSE c.user_low END
    FROM chat_erasure_accounts a JOIN conversations c ON c.id = OLD.conversation_id
    WHERE a.user_id = OLD.user_id AND a.pending_revisions = 1
  );
END;

CREATE TRIGGER queue_released_conversation AFTER DELETE ON reports
BEGIN
  INSERT OR IGNORE INTO closed_chat_cleanup(conversation_id)
  SELECT id FROM unneeded_conversations WHERE id = OLD.conversation_id;
END;

CREATE VIEW privacy_chat_messages AS
SELECT id, conversation_id, sender_id, created_at, hidden AS redacted,
       CASE WHEN hidden THEN '' ELSE body END AS body,
       CASE WHEN hidden THEN '' ELSE client_id END AS client_id
FROM (
  SELECT m.id, m.conversation_id, m.sender_id, m.created_at, m.body, m.client_id,
         (m.redacted OR EXISTS (
           SELECT 1 FROM users WHERE id = m.sender_id AND deleted_at IS NOT NULL
         ) OR (m.client_id GLOB 'review:*' AND EXISTS (
           SELECT 1 FROM conversations c JOIN users peer
             ON peer.id = CASE WHEN m.sender_id = c.user_low THEN c.user_high ELSE c.user_low END
           WHERE c.id = m.conversation_id AND peer.deleted_at IS NOT NULL
         ))) AS hidden
  FROM messages m
);

DROP VIEW privacy_export_messages;
CREATE VIEW privacy_export_messages AS
SELECT m.sender_id AS owner_id, m.id AS row_id, m.conversation_id, m.body, m.created_at AS createdAt
FROM messages AS m JOIN conversations AS c ON c.id = m.conversation_id
JOIN users sender ON sender.id = m.sender_id
WHERE sender.deleted_at IS NULL AND m.sender_id IN (c.user_low, c.user_high)
  AND m.redacted = 0 AND m.client_id NOT GLOB 'review:*';

CREATE TRIGGER erase_account AFTER UPDATE OF deleted_at ON users
WHEN OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL
BEGIN
  INSERT INTO faceit_privacy_reservations(player_id, expires_at, sanction_user_id)
  SELECT player_id, MAX(strftime('%Y-%m-%dT%H:%M:%fZ', COALESCE(unlinked_at, NEW.deleted_at), '+7 days')),
    MAX(CASE WHEN unlinked_at IS NULL AND OLD.banned_at IS NOT NULL THEN NEW.id END)
  FROM faceit_links WHERE user_id = NEW.id AND (
    unlinked_at IS NULL OR unlinked_at > strftime('%Y-%m-%dT%H:%M:%fZ', NEW.deleted_at, '-7 days')
  ) GROUP BY player_id
  ON CONFLICT(player_id) DO UPDATE SET expires_at = MAX(excluded.expires_at, expires_at),
    sanction_user_id = COALESCE(excluded.sanction_user_id, sanction_user_id);

  DELETE FROM faceit_links WHERE user_id = NEW.id;
  DELETE FROM local_email_outbox WHERE user_id = NEW.id OR (user_id IS NULL AND recipient = OLD.email COLLATE NOCASE);
  DELETE FROM account_email_challenges WHERE user_id = NEW.id OR (kind = 'activation' AND email_key = OLD.email_key);
  DELETE FROM sessions WHERE user_id = NEW.id;
  UPDATE recovery_mail_budget SET user_id = NULL WHERE user_id = NEW.id;
  UPDATE email_change_mail_budget SET user_id = '' WHERE user_id = NEW.id;
  DELETE FROM blocks WHERE blocker_id = NEW.id OR blocked_id = NEW.id;
  INSERT INTO chat_erasure_accounts(user_id, pending_revisions)
  SELECT NEW.id, EXISTS (SELECT 1 FROM conversation_reads WHERE user_id = NEW.id LIMIT 1 OFFSET 32)
  WHERE EXISTS (SELECT 1 FROM conversation_reads WHERE user_id = NEW.id);
  UPDATE users SET chat_privacy_revision = chat_privacy_revision + 1
  WHERE deleted_at IS NULL AND id IN (
    SELECT CASE WHEN c.user_low = NEW.id THEN c.user_high ELSE c.user_low END
    FROM chat_erasure_accounts a CROSS JOIN conversation_reads r ON r.user_id = a.user_id
    CROSS JOIN conversations c ON c.id = r.conversation_id
    WHERE a.user_id = NEW.id AND a.pending_revisions = 0 LIMIT 32
  );

  DELETE FROM player_reviews WHERE target_user_id = NEW.id OR actor_id = NEW.id;
  DELETE FROM admin_actions WHERE target_user_id = NEW.id AND action IN ('review_notice', 'ban', 'unban');

  UPDATE users SET username = 'Deleted player', username_key = 'deleted:' || id,
    email = '', email_key = 'deleted:' || id, password_hash = '', email_verified_at = NULL,
    bio = '', language = 'en', locale = 'en-GB', time_zone = 'UTC', game_role = NULL,
    availability = '[]', spoken_languages = '[]', is_admin = 0, banned_at = NULL,
    ban_reason = NULL, unread_count = 0, chat_privacy_revision = 0, created_at = '1970-01-01T00:00:00.000Z'
  WHERE id = NEW.id;
END;
