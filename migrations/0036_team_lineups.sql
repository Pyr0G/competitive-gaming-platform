CREATE TABLE lineup_events (
  id TEXT PRIMARY KEY NOT NULL CHECK(
    typeof(id) = 'text' AND length(id) BETWEEN 1 AND 128 AND instr(id, char(0)) = 0 AND id NOT GLOB '*[^a-zA-Z0-9._~-]*'
  ),
  name TEXT NOT NULL CHECK(length(name) BETWEEN 3 AND 80),
  game TEXT NOT NULL CHECK(game IN ('cs2', 'valorant')),
  capacity INTEGER NOT NULL CHECK(typeof(capacity) = 'integer' AND capacity >= 2),
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'completed', 'cancelled')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    CHECK(length(created_at) = 24 AND strftime('%Y-%m-%dT%H:%M:%fZ', created_at, '+0 days') IS created_at)
);

CREATE TABLE lineup_entries (
  event_id TEXT NOT NULL REFERENCES lineup_events(id) ON DELETE CASCADE,
  team_id TEXT NOT NULL,
  registered_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CHECK(length(registered_at) = 24 AND strftime('%Y-%m-%dT%H:%M:%fZ', registered_at, '+0 days') IS registered_at),
  PRIMARY KEY(event_id, team_id)
);
CREATE INDEX lineup_entries_team ON lineup_entries(team_id, event_id);

CREATE TABLE lineup_team_snapshots (
  event_id TEXT NOT NULL,
  team_id TEXT NOT NULL,
  name TEXT NOT NULL,
  tag TEXT NOT NULL,
  edit_revision INTEGER NOT NULL,
  PRIMARY KEY(event_id, team_id),
  FOREIGN KEY(event_id, team_id) REFERENCES lineup_entries(event_id, team_id) ON DELETE CASCADE
);
CREATE INDEX lineup_snapshots_team ON lineup_team_snapshots(team_id, event_id);
CREATE INDEX moderation_team_edits ON moderation_log(team_id, id DESC) WHERE action = 'edit';

CREATE TABLE lineup_players (
  event_id TEXT NOT NULL,
  team_id TEXT NOT NULL,
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  faceit_link_id TEXT REFERENCES faceit_links(id) ON DELETE SET NULL,
  role TEXT NOT NULL CHECK(role IN ('captain', 'member')),
  position TEXT NOT NULL CHECK(position IN ('starter', 'substitute')),
  UNIQUE(event_id, user_id),
  FOREIGN KEY(event_id, team_id) REFERENCES lineup_entries(event_id, team_id) ON DELETE CASCADE
);
CREATE INDEX lineup_players_user ON lineup_players(user_id, event_id);
CREATE INDEX lineup_players_team ON lineup_players(event_id, team_id);
CREATE INDEX lineup_players_link ON lineup_players(faceit_link_id);

CREATE TABLE lineup_faceit_reservations (
  event_id TEXT NOT NULL REFERENCES lineup_events(id) ON DELETE CASCADE,
  player_id TEXT NOT NULL,
  PRIMARY KEY(event_id, player_id)
);

CREATE TABLE lineup_results (
  id TEXT PRIMARY KEY NOT NULL CHECK(
    typeof(id) = 'text' AND length(id) BETWEEN 1 AND 128 AND instr(id, char(0)) = 0 AND id NOT GLOB '*[^a-zA-Z0-9._~-]*'
  ),
  event_id TEXT NOT NULL,
  team_id TEXT NOT NULL,
  opponent_id TEXT NOT NULL CHECK(opponent_id <> team_id),
  best_of INTEGER NOT NULL CHECK(best_of IN (1, 3)),
  score INTEGER NOT NULL CHECK(score IN (0, 1, 2)),
  opponent_score INTEGER NOT NULL CHECK(opponent_score IN (0, 1, 2)),
  source TEXT NOT NULL CHECK(length(trim(source)) BETWEEN 3 AND 300),
  confirmed_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CHECK(length(confirmed_at) = 24 AND strftime('%Y-%m-%dT%H:%M:%fZ', confirmed_at, '+0 days') IS confirmed_at),
  CHECK(score <> opponent_score AND MAX(score, opponent_score) = (best_of + 1) / 2),
  FOREIGN KEY(event_id, team_id) REFERENCES lineup_entries(event_id, team_id) ON DELETE CASCADE,
  FOREIGN KEY(event_id, opponent_id) REFERENCES lineup_entries(event_id, team_id) ON DELETE CASCADE
);
CREATE INDEX lineup_results_team ON lineup_results(event_id, team_id);
CREATE INDEX lineup_results_opponent ON lineup_results(event_id, opponent_id);

CREATE VIEW active_team_locks AS
SELECT team_id, event_id FROM lineup_entries JOIN lineup_events ON id = event_id WHERE status = 'active';

CREATE VIEW eligible_lineup_teams AS
SELECT id, game FROM teams
WHERE status = 'approved' AND game IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM current_team_moderation WHERE team_id = teams.id AND status = 'suspended')
  AND EXISTS (SELECT 1 FROM team_members WHERE team_id = teams.id AND user_id = teams.captain_id AND role = 'captain')
  AND (SELECT COUNT(*) FROM team_members WHERE team_id = teams.id AND position = 'starter') = 5
  AND (SELECT COUNT(*) FROM team_members WHERE team_id = teams.id AND position = 'substitute') <= 2
  AND NOT EXISTS (
    SELECT 1 FROM team_members m LEFT JOIN unbanned_users u ON u.id = m.user_id
    WHERE m.team_id = teams.id AND u.id IS NULL
  );

CREATE TRIGGER freeze_event_lineup BEFORE INSERT ON lineup_entries
BEGIN
  SELECT RAISE(ABORT, 'Ineligible lineup') WHERE NOT EXISTS (
    SELECT 1 FROM lineup_events e JOIN eligible_lineup_teams t ON t.game = e.game
    WHERE e.id = NEW.event_id AND t.id = NEW.team_id AND e.status = 'active'
      AND (SELECT COUNT(*) FROM lineup_entries WHERE event_id = e.id) < e.capacity
  ) OR EXISTS (
    SELECT 1 FROM team_members m JOIN lineup_players p ON p.user_id = m.user_id
    WHERE p.event_id = NEW.event_id AND m.team_id = NEW.team_id
  ) OR EXISTS (
    SELECT 1 FROM team_members m
    JOIN faceit_links current ON current.user_id = m.user_id AND current.unlinked_at IS NULL
    JOIN lineup_faceit_reservations r ON r.player_id = current.player_id
    WHERE m.team_id = NEW.team_id AND r.event_id = NEW.event_id
  );
END;

CREATE TRIGGER lock_registered_join BEFORE INSERT ON team_members
WHEN EXISTS (SELECT 1 FROM active_team_locks WHERE team_id = NEW.team_id)
BEGIN
  SELECT RAISE(ABORT, 'Roster locked');
END;

CREATE TRIGGER lock_registered_position BEFORE UPDATE ON team_members
WHEN EXISTS (SELECT 1 FROM active_team_locks WHERE team_id IN (OLD.team_id, NEW.team_id))
  AND NOT EXISTS (SELECT 1 FROM users WHERE id = OLD.user_id AND deleted_at IS NOT NULL)
BEGIN
  SELECT RAISE(ABORT, 'Roster locked');
END;

CREATE TRIGGER lock_registered_departure BEFORE DELETE ON team_members
WHEN EXISTS (SELECT 1 FROM active_team_locks WHERE team_id = OLD.team_id)
  AND NOT EXISTS (SELECT 1 FROM users WHERE id = OLD.user_id AND deleted_at IS NOT NULL)
BEGIN
  SELECT RAISE(ABORT, 'Roster locked');
END;

CREATE TRIGGER lock_registered_captain BEFORE UPDATE OF captain_id, game, status ON teams
WHEN EXISTS (SELECT 1 FROM active_team_locks WHERE team_id = OLD.id)
  AND (OLD.status <> NEW.status OR OLD.game IS NOT NEW.game OR (
    OLD.captain_id IS NOT NEW.captain_id
    AND NOT (NEW.captain_id IS NULL AND EXISTS (
      SELECT 1 FROM users WHERE id = OLD.captain_id AND deleted_at IS NOT NULL
    ))
  ))
BEGIN
  SELECT RAISE(ABORT, 'Roster locked');
END;

CREATE TRIGGER lock_registered_closure BEFORE DELETE ON teams
WHEN EXISTS (SELECT 1 FROM active_team_locks WHERE team_id = OLD.id)
  AND EXISTS (
    SELECT 1 FROM team_members m JOIN users u ON u.id = m.user_id
    WHERE m.team_id = OLD.id AND u.deleted_at IS NULL
  )
BEGIN
  SELECT RAISE(ABORT, 'Roster locked');
END;

CREATE TRIGGER protect_registered_entry BEFORE DELETE ON lineup_entries
WHEN EXISTS (SELECT 1 FROM lineup_events WHERE id = OLD.event_id)
BEGIN
  SELECT RAISE(ABORT, 'Lineup entries are immutable');
END;

CREATE TRIGGER protect_lineup_snapshot BEFORE DELETE ON lineup_team_snapshots
WHEN EXISTS (SELECT 1 FROM lineup_events WHERE id = OLD.event_id)
BEGIN
  SELECT RAISE(ABORT, 'Team snapshots are immutable');
END;

CREATE TRIGGER protect_lineup_player BEFORE DELETE ON lineup_players
WHEN EXISTS (SELECT 1 FROM lineup_events WHERE id = OLD.event_id)
BEGIN
  SELECT RAISE(ABORT, 'Lineup members are immutable');
END;

CREATE TRIGGER protect_lineup_result BEFORE DELETE ON lineup_results
WHEN EXISTS (SELECT 1 FROM lineup_events WHERE id = OLD.event_id)
BEGIN
  SELECT RAISE(ABORT, 'Lineup results are immutable');
END;

CREATE TRIGGER snapshot_event_lineup AFTER INSERT ON lineup_entries
BEGIN
  INSERT INTO lineup_team_snapshots(event_id, team_id, name, tag, edit_revision)
  SELECT NEW.event_id, id, name, tag, COALESCE((
    SELECT MAX(id) FROM moderation_log WHERE team_id = teams.id AND action = 'edit'
  ), 0)
  FROM teams WHERE id = NEW.team_id;

  INSERT INTO lineup_players(event_id, team_id, user_id, faceit_link_id, role, position)
  SELECT NEW.event_id, m.team_id, m.user_id, f.id, m.role, m.position
  FROM team_members m JOIN teams t ON t.id = m.team_id
  LEFT JOIN faceit_links f ON f.user_id = m.user_id AND f.unlinked_at IS NULL AND t.game = 'cs2'
  WHERE m.team_id = NEW.team_id;

  INSERT INTO lineup_faceit_reservations(event_id, player_id)
  SELECT p.event_id, f.player_id FROM lineup_players p JOIN faceit_links f ON f.id = p.faceit_link_id
  WHERE p.event_id = NEW.event_id AND p.team_id = NEW.team_id;
END;

CREATE TRIGGER require_active_faceit_reservation BEFORE INSERT ON lineup_faceit_reservations
WHEN NOT EXISTS (SELECT 1 FROM lineup_events WHERE id = NEW.event_id AND status = 'active' AND game = 'cs2')
BEGIN
  SELECT RAISE(ABORT, 'Inactive CS2 event');
END;

CREATE TRIGGER immutable_lineup_reservation BEFORE UPDATE ON lineup_faceit_reservations
BEGIN
  SELECT RAISE(ABORT, 'Lineup reservations are immutable');
END;

CREATE TRIGGER protect_lineup_reservation BEFORE DELETE ON lineup_faceit_reservations
WHEN EXISTS (SELECT 1 FROM lineup_events WHERE id = OLD.event_id AND status = 'active')
BEGIN
  SELECT RAISE(ABORT, 'Lineup reservations are immutable');
END;

CREATE TRIGGER release_lineup_reservations AFTER UPDATE OF status ON lineup_events
WHEN NEW.status <> 'active'
BEGIN
  DELETE FROM lineup_faceit_reservations WHERE event_id = NEW.id;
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

CREATE TRIGGER erase_lineup_identity BEFORE UPDATE OF deleted_at ON users
WHEN OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL
BEGIN
  UPDATE lineup_players SET user_id = NULL, faceit_link_id = NULL WHERE user_id = NEW.id;
END;

CREATE TRIGGER immutable_lineup_entry BEFORE UPDATE ON lineup_entries
BEGIN
  SELECT RAISE(ABORT, 'Lineup entries are immutable');
END;

CREATE TRIGGER immutable_lineup_snapshot BEFORE UPDATE ON lineup_team_snapshots
BEGIN
  SELECT RAISE(ABORT, 'Team snapshots are immutable');
END;

CREATE TRIGGER immutable_lineup_player BEFORE UPDATE ON lineup_players
WHEN OLD.event_id <> NEW.event_id OR OLD.team_id <> NEW.team_id OR OLD.role <> NEW.role OR OLD.position <> NEW.position
  OR (NEW.user_id IS NOT NULL AND OLD.user_id IS NOT NEW.user_id)
  OR (NEW.faceit_link_id IS NOT NULL AND OLD.faceit_link_id IS NOT NEW.faceit_link_id)
BEGIN
  SELECT RAISE(ABORT, 'Lineup members are immutable');
END;

CREATE TRIGGER immutable_lineup_event BEFORE UPDATE ON lineup_events
WHEN OLD.status <> 'active' OR OLD.id <> NEW.id OR OLD.name <> NEW.name OR OLD.game <> NEW.game
  OR OLD.created_at <> NEW.created_at OR OLD.capacity <> NEW.capacity
BEGIN
  SELECT RAISE(ABORT, 'Only active events can be completed or cancelled');
END;

CREATE TRIGGER immutable_lineup_result BEFORE UPDATE ON lineup_results
BEGIN
  SELECT RAISE(ABORT, 'Lineup results are immutable');
END;
