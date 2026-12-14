CREATE TABLE player_game_accounts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK(provider IN ('faceit', 'steam', 'riot')),
  game TEXT NOT NULL CHECK(game IN ('cs2', 'valorant')),
  lookup TEXT NOT NULL CHECK(length(lookup) BETWEEN 2 AND 64),
  region TEXT CHECK(region IS NULL OR region IN ('europe', 'americas', 'asia')),
  external_id TEXT NOT NULL CHECK(length(external_id) BETWEEN 1 AND 128),
  display_name TEXT NOT NULL CHECK(length(display_name) BETWEEN 1 AND 64),
  elo INTEGER CHECK(elo IS NULL OR elo BETWEEN 0 AND 10000),
  skill_level INTEGER CHECK(skill_level IS NULL OR skill_level BETWEEN 1 AND 10),
  rank_label TEXT CHECK(rank_label IS NULL OR length(rank_label) BETWEEN 1 AND 40),
  play_hours INTEGER CHECK(play_hours IS NULL OR play_hours BETWEEN 0 AND 200000),
  verification TEXT NOT NULL DEFAULT 'pending' CHECK(verification IN ('pending', 'verified')),
  source TEXT NOT NULL CHECK(source IN ('live', 'sandbox')),
  synced_at TEXT NOT NULL,
  verified_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (user_id, provider),
  CHECK((verification = 'verified') = (verified_at IS NOT NULL))
);
CREATE UNIQUE INDEX player_game_accounts_verified_owner
  ON player_game_accounts(provider, external_id, source) WHERE verification = 'verified';
CREATE INDEX player_game_accounts_public
  ON player_game_accounts(user_id, verification);

CREATE TRIGGER erase_player_game_accounts AFTER UPDATE OF deleted_at ON users
WHEN OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL
BEGIN
  DELETE FROM player_game_accounts WHERE user_id = NEW.id;
END;

CREATE TRIGGER revoke_faceit_game_accounts AFTER UPDATE OF unlinked_at ON faceit_links
WHEN OLD.unlinked_at IS NULL AND NEW.unlinked_at IS NOT NULL
BEGIN
  UPDATE player_game_accounts SET verification = 'pending', verified_at = NULL
  WHERE user_id = NEW.user_id AND provider = 'faceit' AND source = 'live'
    AND external_id = NEW.player_id;
END;
