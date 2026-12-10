ALTER TABLE teams ADD COLUMN game TEXT
  CHECK(game IN ('cs2', 'valorant'));
CREATE INDEX teams_game_created ON teams(game, created_at DESC, id DESC)
  WHERE game IS NOT NULL;
