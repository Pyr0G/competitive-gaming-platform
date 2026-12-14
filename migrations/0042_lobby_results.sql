ALTER TABLE lineup_results RENAME TO previous_results;

CREATE TABLE lineup_results (
  id TEXT PRIMARY KEY NOT NULL CHECK(
    typeof(id) = 'text' AND length(id) BETWEEN 1 AND 128 AND instr(id, char(0)) = 0 AND id NOT GLOB '*[^a-zA-Z0-9._~-]*'
  ),
  event_id TEXT NOT NULL,
  team_id TEXT NOT NULL,
  opponent_id TEXT NOT NULL CHECK(opponent_id <> team_id),
  best_of INTEGER NOT NULL CHECK(best_of IN (1, 3, 5)),
  score INTEGER NOT NULL CHECK(score IN (0, 1, 2, 3)),
  opponent_score INTEGER NOT NULL CHECK(opponent_score IN (0, 1, 2, 3)),
  source TEXT NOT NULL CHECK(length(trim(source)) BETWEEN 3 AND 300),
  confirmed_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CHECK(length(confirmed_at) = 24 AND strftime('%Y-%m-%dT%H:%M:%fZ', confirmed_at, '+0 days') IS confirmed_at),
  CHECK(score <> opponent_score AND MAX(score, opponent_score) = (best_of + 1) / 2),
  FOREIGN KEY(event_id, team_id) REFERENCES lineup_entries(event_id, team_id) ON DELETE CASCADE,
  FOREIGN KEY(event_id, opponent_id) REFERENCES lineup_entries(event_id, team_id) ON DELETE CASCADE
);

INSERT INTO lineup_results(id,event_id,team_id,opponent_id,best_of,score,opponent_score,source,confirmed_at)
SELECT id,event_id,team_id,opponent_id,best_of,score,opponent_score,source,confirmed_at FROM previous_results;
DROP TABLE previous_results;

CREATE INDEX lineup_results_team ON lineup_results(event_id, team_id);
CREATE INDEX lineup_results_opponent ON lineup_results(event_id, opponent_id);

CREATE TRIGGER protect_lineup_result BEFORE DELETE ON lineup_results
WHEN EXISTS (SELECT 1 FROM lineup_events WHERE id = OLD.event_id)
BEGIN
  SELECT RAISE(ABORT, 'Lineup results are immutable');
END;

CREATE TRIGGER validate_lineup_result BEFORE INSERT ON lineup_results
BEGIN
  SELECT RAISE(ABORT, 'Invalid lineup result') WHERE NOT EXISTS (
    SELECT 1 FROM lineup_events e WHERE e.id = NEW.event_id AND e.status = 'active'
      AND (SELECT COUNT(*) FROM eligible_lineup_teams
           WHERE id IN (NEW.team_id, NEW.opponent_id) AND game = e.game) = 2
      AND NOT EXISTS (
        SELECT 1 FROM lineup_players p LEFT JOIN team_members m
          ON m.team_id = p.team_id AND m.user_id = p.user_id AND m.role = p.role AND m.position = p.position
        WHERE p.event_id = e.id AND p.team_id IN (NEW.team_id, NEW.opponent_id) AND m.user_id IS NULL
      )
  );
END;

CREATE TRIGGER immutable_lineup_result BEFORE UPDATE ON lineup_results
BEGIN
  SELECT RAISE(ABORT, 'Lineup results are immutable');
END;

CREATE UNIQUE INDEX match_lobbies_destination ON match_lobbies(next_match_id, next_slot)
WHERE next_match_id IS NOT NULL;

CREATE TRIGGER clear_lobby_reports AFTER UPDATE OF best_of ON match_lobbies
BEGIN
  DELETE FROM match_reports WHERE match_id = NEW.match_id;
END;

CREATE TRIGGER record_lobby_result AFTER UPDATE OF status ON match_lobbies
WHEN NEW.status = 'verified' AND OLD.status <> 'verified'
BEGIN
  SELECT RAISE(ABORT, 'Lobby cannot be verified')
  WHERE EXISTS (SELECT 1 FROM match_disputes WHERE match_id = NEW.match_id AND status = 'open');

  INSERT INTO lineup_results(id, event_id, team_id, opponent_id, best_of, score, opponent_score, source, confirmed_at)
  VALUES ('lobby.' || NEW.match_id, NEW.tournament_id, NEW.team_a_id, NEW.team_b_id, NEW.best_of,
    NEW.score_a, NEW.score_b, CASE OLD.status WHEN 'disputed' THEN 'Moderator decision' ELSE 'Captain reports' END,
    NEW.verified_at);

  UPDATE match_lobbies SET
    team_a_id = CASE WHEN NEW.next_slot = 'a' THEN NEW.winner_team_id ELSE team_a_id END,
    team_b_id = CASE WHEN NEW.next_slot = 'b' THEN NEW.winner_team_id ELSE team_b_id END,
    updated_at = NEW.verified_at
  WHERE match_id = NEW.next_match_id AND tournament_id = NEW.tournament_id AND status = 'open'
    AND ((NEW.next_slot = 'a' AND team_a_id IS NULL AND team_b_id IS NOT NEW.winner_team_id)
      OR (NEW.next_slot = 'b' AND team_b_id IS NULL AND team_a_id IS NOT NEW.winner_team_id))
    AND NOT EXISTS (SELECT 1 FROM match_reports WHERE match_id = NEW.next_match_id)
    AND NOT EXISTS (SELECT 1 FROM match_disputes WHERE match_id = NEW.next_match_id);

  SELECT RAISE(ABORT, 'Unavailable bracket slot')
  WHERE NEW.next_match_id IS NOT NULL AND changes() <> 1;
END;
