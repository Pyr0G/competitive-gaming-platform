ALTER TABLE player_game_accounts ADD COLUMN steam_policy TEXT;

CREATE TABLE steam_link_requests (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  session_hash TEXT NOT NULL REFERENCES sessions(token_hash) ON DELETE CASCADE,
  state_hash TEXT NOT NULL UNIQUE,
  policy TEXT NOT NULL,
  consumed INTEGER NOT NULL DEFAULT 0 CHECK(consumed IN (0, 1)),
  expires_at TEXT NOT NULL
);
CREATE INDEX steam_link_sessions ON steam_link_requests(session_hash);
CREATE INDEX steam_link_expiry ON steam_link_requests(expires_at);

DELETE FROM integration_cache WHERE provider = 'steam';
