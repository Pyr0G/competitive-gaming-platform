ALTER TABLE users ADD COLUMN deleted_at TEXT;
ALTER TABLE messages ADD COLUMN redacted INTEGER NOT NULL DEFAULT 0 CHECK(redacted IN (0, 1));
CREATE INDEX messages_sender ON messages(sender_id);
CREATE INDEX users_erased ON users(deleted_at, id) WHERE deleted_at IS NOT NULL;

CREATE TABLE faceit_privacy_reservations (
  player_id TEXT PRIMARY KEY NOT NULL,
  expires_at TEXT NOT NULL,
  sanction_user_id TEXT REFERENCES users(id)
);
CREATE INDEX faceit_privacy_expiry ON faceit_privacy_reservations(expires_at) WHERE sanction_user_id IS NULL;

ALTER TABLE local_email_outbox ADD COLUMN user_id TEXT REFERENCES users(id);
UPDATE local_email_outbox SET user_id = (
  SELECT id FROM users WHERE email_key = lower(local_email_outbox.recipient)
) WHERE kind <> 'confirm-email';
UPDATE local_email_outbox SET user_id = (
  SELECT ch.user_id FROM account_email_challenges ch
  WHERE ch.kind = 'confirm-email' AND ch.email_key = lower(local_email_outbox.recipient)
    AND ch.expires_at > unixepoch() AND ch.expires_at - 1800 <= unixepoch(local_email_outbox.created_at)
  GROUP BY ch.email_key HAVING count(*) = 1
) WHERE kind = 'confirm-email';
DELETE FROM local_email_outbox WHERE user_id IS NULL AND (
  kind <> 'activation' OR NOT EXISTS (
    SELECT 1 FROM account_email_challenges ch WHERE ch.kind = 'activation'
      AND ch.email_key = lower(local_email_outbox.recipient) AND ch.expires_at > unixepoch()
      AND ch.expires_at - 86400 <= unixepoch(local_email_outbox.created_at)
  )
);

CREATE TRIGGER associate_activation_mail AFTER INSERT ON users
BEGIN
  UPDATE local_email_outbox SET user_id = NEW.id WHERE kind = 'activation' AND user_id IS NULL AND recipient = NEW.email COLLATE NOCASE;
END;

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
  DELETE FROM conversation_reads WHERE user_id = NEW.id;

  UPDATE messages SET body = ' ', client_id = 'deleted:' || id, redacted = 1 WHERE sender_id = NEW.id;
  UPDATE messages SET body = ' ', client_id = 'deleted:' || id, redacted = 1
  WHERE conversation_id IN (SELECT id FROM conversations WHERE user_low = NEW.id OR user_high = NEW.id)
    AND client_id IN (SELECT 'review:' || id FROM player_reviews WHERE target_user_id = NEW.id);
  DELETE FROM player_reviews WHERE target_user_id = NEW.id OR actor_id = NEW.id;
  DELETE FROM admin_actions WHERE target_user_id = NEW.id AND action IN ('review_notice', 'ban', 'unban');

  UPDATE users SET username = 'Deleted player', username_key = 'deleted:' || id,
    email = '', email_key = 'deleted:' || id, password_hash = '', email_verified_at = NULL,
    bio = '', language = 'en', locale = 'en-GB', time_zone = 'UTC', game_role = NULL,
    availability = '[]', spoken_languages = '[]', is_admin = 0, banned_at = NULL,
    ban_reason = NULL, unread_count = 0, created_at = '1970-01-01T00:00:00.000Z'
  WHERE id = NEW.id;
END;
