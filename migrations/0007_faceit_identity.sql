ALTER TABLE users DROP COLUMN game_level;

CREATE TABLE faceit_link_requests (
  user_id TEXT PRIMARY KEY REFERENCES users(id),
  session_hash TEXT NOT NULL REFERENCES sessions(token_hash) ON DELETE CASCADE,
  state_hash TEXT NOT NULL UNIQUE,
  verifier TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  consumed INTEGER NOT NULL DEFAULT 0 CHECK(consumed IN (0, 1))
);
CREATE INDEX faceit_requests_session ON faceit_link_requests(session_hash);
CREATE INDEX faceit_requests_expiry ON faceit_link_requests(expires_at);

CREATE TABLE faceit_links (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  player_id TEXT NOT NULL,
  linked_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  unlinked_at TEXT,
  nickname TEXT CHECK(length(nickname) BETWEEN 1 AND 64),
  level INTEGER CHECK(level BETWEEN 1 AND 10),
  checked_at TEXT,
  refresh_failed INTEGER NOT NULL DEFAULT 0 CHECK(refresh_failed IN (0, 1)),
  refresh_id TEXT,
  retry_after TEXT
);
CREATE UNIQUE INDEX faceit_links_active_user ON faceit_links(user_id) WHERE unlinked_at IS NULL;
CREATE UNIQUE INDEX faceit_links_active_player ON faceit_links(player_id) WHERE unlinked_at IS NULL;
CREATE INDEX faceit_links_transfers ON faceit_links(player_id, unlinked_at) WHERE unlinked_at IS NOT NULL;

CREATE TRIGGER faceit_links_immutable_owner BEFORE UPDATE OF id, user_id, player_id, linked_at ON faceit_links
BEGIN
  SELECT RAISE(ABORT, 'Identity history is immutable');
END;
