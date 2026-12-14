ALTER TABLE users ADD COLUMN banned_until TEXT CHECK (
  banned_until IS NULL OR (banned_at IS NOT NULL AND strftime('%Y-%m-%dT%H:%M:%fZ', banned_until) IS banned_until)
);
ALTER TABLE team_moderation ADD COLUMN suspended_until TEXT CHECK (
  suspended_until IS NULL OR (status = 'suspended' AND strftime('%Y-%m-%dT%H:%M:%fZ', suspended_until) IS suspended_until)
);
ALTER TABLE admin_actions ADD COLUMN expires_at TEXT;
ALTER TABLE moderation_log ADD COLUMN expires_at TEXT;
ALTER TABLE faceit_privacy_reservations ADD COLUMN sanction_until TEXT;

CREATE VIEW user_access AS
SELECT users.*, CASE WHEN banned_until IS NULL OR banned_until > strftime('%Y-%m-%dT%H:%M:%fZ','now')
  THEN banned_at END AS current_ban
FROM users;

CREATE VIEW unbanned_users AS
SELECT * FROM user_access WHERE current_ban IS NULL AND deleted_at IS NULL;

CREATE VIEW banned_users AS
SELECT id, username, banned_at, banned_until, ban_reason
FROM user_access WHERE current_ban IS NOT NULL AND deleted_at IS NULL;

CREATE VIEW current_team_moderation AS
SELECT * FROM team_moderation
WHERE suspended_until IS NULL OR suspended_until > strftime('%Y-%m-%dT%H:%M:%fZ','now');

CREATE INDEX faceit_timed_sanction ON faceit_privacy_reservations(sanction_until)
  WHERE sanction_until IS NOT NULL;

DROP TRIGGER erase_account;
CREATE TRIGGER erase_account AFTER UPDATE OF deleted_at ON users
WHEN OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL
BEGIN
  INSERT INTO faceit_privacy_reservations(player_id, expires_at, sanction_user_id, sanction_until)
  SELECT player_id, MAX(strftime('%Y-%m-%dT%H:%M:%fZ', COALESCE(unlinked_at, NEW.deleted_at), '+7 days')),
    MAX(CASE WHEN unlinked_at IS NULL AND OLD.banned_at IS NOT NULL
      AND (OLD.banned_until IS NULL OR OLD.banned_until > NEW.deleted_at) THEN NEW.id END),
    MAX(CASE WHEN unlinked_at IS NULL AND OLD.banned_until > NEW.deleted_at THEN OLD.banned_until END)
  FROM faceit_links WHERE user_id = NEW.id AND (
    unlinked_at IS NULL OR unlinked_at > strftime('%Y-%m-%dT%H:%M:%fZ', NEW.deleted_at, '-7 days')
  ) GROUP BY player_id
  ON CONFLICT(player_id) DO UPDATE SET expires_at = MAX(excluded.expires_at, expires_at),
    sanction_user_id = COALESCE(excluded.sanction_user_id, sanction_user_id),
    sanction_until = CASE WHEN excluded.sanction_user_id IS NOT NULL THEN excluded.sanction_until ELSE sanction_until END;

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
    availability = '[]', spoken_languages = '[]', is_admin = 0, banned_at = NULL, banned_until = NULL,
    ban_reason = NULL, unread_count = 0, chat_privacy_revision = 0, created_at = '1970-01-01T00:00:00.000Z'
  WHERE id = NEW.id;
END;
