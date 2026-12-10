CREATE VIEW privacy_export_accounts AS
SELECT id AS owner_id, username, email, email_verified_at, bio, created_at, language, locale,
       time_zone, game_role, availability, spoken_languages
FROM users WHERE deleted_at IS NULL;

CREATE VIEW privacy_export_faceit_links AS
SELECT user_id AS owner_id, rowid AS row_id, player_id AS playerId, nickname, level,
       linked_at AS linkedAt, unlinked_at AS unlinkedAt
FROM faceit_links;

CREATE VIEW privacy_export_team_memberships AS
SELECT tm.user_id AS owner_id, tm.rowid AS row_id, t.name, t.tag, t.game, tm.role, tm.joined_at AS joinedAt
FROM team_members AS tm JOIN teams AS t ON tm.team_id = t.id;

CREATE VIEW privacy_export_messages AS
SELECT m.sender_id AS owner_id, m.id AS row_id, m.conversation_id, m.body, m.created_at AS createdAt
FROM messages AS m JOIN conversations AS c ON c.id = m.conversation_id
WHERE m.sender_id IN (c.user_low, c.user_high) AND m.redacted = 0 AND m.client_id NOT GLOB 'review:*';

CREATE INDEX privacy_export_links_by_user ON faceit_links(user_id);

CREATE TABLE account_export_grants (
  session_hash TEXT PRIMARY KEY REFERENCES sessions(token_hash) ON DELETE CASCADE,
  token_hash TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  last_link INTEGER NOT NULL,
  last_membership INTEGER NOT NULL,
  last_message INTEGER NOT NULL
);
