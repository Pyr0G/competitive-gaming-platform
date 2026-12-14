CREATE TABLE tournament_checkins (
  tournament_id TEXT PRIMARY KEY CHECK(length(tournament_id) BETWEEN 2 AND 48),
  game TEXT NOT NULL DEFAULT 'cs2' CHECK(game IN ('cs2', 'valorant')),
  format TEXT NOT NULL DEFAULT 'single_elimination' CHECK(format IN ('single_elimination', 'round_robin')),
  slots INTEGER NOT NULL CHECK(slots BETWEEN 2 AND 64),
  opens_at TEXT NOT NULL,
  closes_at TEXT NOT NULL,
  finalized_at TEXT,
  opened_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  CHECK(closes_at > opens_at)
);

CREATE TABLE tournament_registrations (
  tournament_id TEXT NOT NULL REFERENCES tournament_checkins(tournament_id) ON DELETE CASCADE,
  team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK(status IN ('registered', 'checked_in', 'waitlist', 'disqualified_noshow', 'disqualified_ineligible')),
  waitlist_position INTEGER CHECK(waitlist_position IS NULL OR waitlist_position > 0),
  registered_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  registered_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  checked_in_at TEXT,
  PRIMARY KEY (tournament_id, team_id),
  CHECK((status = 'waitlist') = (waitlist_position IS NOT NULL)),
  CHECK(status <> 'checked_in' OR checked_in_at IS NOT NULL)
);
CREATE INDEX tournament_registrations_queue
  ON tournament_registrations(tournament_id, status, waitlist_position);
CREATE INDEX tournament_registrations_team ON tournament_registrations(team_id, tournament_id);
CREATE INDEX tournament_checkins_recent ON tournament_checkins(updated_at DESC, tournament_id);

DROP VIEW active_team_locks;
CREATE VIEW active_team_locks AS
SELECT team_id, event_id FROM lineup_entries JOIN lineup_events ON id = event_id WHERE status = 'active'
UNION ALL
SELECT team_id, tournament_id FROM tournament_registrations JOIN tournament_checkins USING (tournament_id)
WHERE finalized_at IS NULL;

CREATE TRIGGER promote_registration AFTER DELETE ON tournament_registrations
WHEN OLD.status IN ('registered', 'checked_in')
BEGIN
  UPDATE tournament_registrations
    SET status = CASE WHEN checked_in_at IS NULL THEN 'registered' ELSE 'checked_in' END,
      waitlist_position = NULL
  WHERE tournament_id = OLD.tournament_id AND team_id = (
    SELECT r.team_id FROM tournament_registrations r
    JOIN tournament_checkins c ON c.tournament_id = r.tournament_id
    JOIN eligible_lineup_teams t ON t.id = r.team_id AND t.game = c.game
    WHERE r.tournament_id = OLD.tournament_id AND r.status = 'waitlist'
      AND c.finalized_at IS NULL AND c.closes_at > strftime('%Y-%m-%dT%H:%M:%fZ','now')
    ORDER BY r.waitlist_position LIMIT 1
  );
END;

CREATE TRIGGER finalize_tournament AFTER UPDATE OF finalized_at ON tournament_checkins
WHEN OLD.finalized_at IS NULL AND NEW.finalized_at IS NOT NULL
BEGIN
  INSERT INTO lineup_events(id, name, game, capacity)
    VALUES (NEW.tournament_id, 'CGP ' || NEW.tournament_id, NEW.game, NEW.slots);

  UPDATE tournament_registrations
    SET status = CASE WHEN status = 'registered' THEN 'disqualified_noshow' ELSE 'disqualified_ineligible' END
  WHERE tournament_id = NEW.tournament_id AND (status = 'registered' OR (status = 'checked_in'
    AND NOT EXISTS (SELECT 1 FROM eligible_lineup_teams t WHERE t.id = tournament_registrations.team_id AND t.game = NEW.game)));

  UPDATE tournament_registrations SET status = 'checked_in', waitlist_position = NULL
  WHERE tournament_id = NEW.tournament_id AND team_id IN (
    SELECT r.team_id FROM tournament_registrations r
    JOIN eligible_lineup_teams t ON t.id = r.team_id AND t.game = NEW.game
    WHERE r.tournament_id = NEW.tournament_id AND r.status = 'waitlist' AND r.checked_in_at IS NOT NULL
    ORDER BY r.waitlist_position
    LIMIT MAX(0, NEW.slots - (SELECT COUNT(*) FROM tournament_registrations
      WHERE tournament_id = NEW.tournament_id AND status = 'checked_in'))
  );

  INSERT INTO lineup_entries(event_id, team_id, registered_at)
  SELECT tournament_id, team_id, registered_at FROM tournament_registrations
  WHERE tournament_id = NEW.tournament_id AND status = 'checked_in';
END;

CREATE TABLE match_lobbies (
  match_id TEXT PRIMARY KEY CHECK(length(match_id) BETWEEN 2 AND 80),
  tournament_id TEXT NOT NULL REFERENCES tournament_checkins(tournament_id),
  team_a_id TEXT REFERENCES teams(id) ON DELETE SET NULL,
  team_b_id TEXT REFERENCES teams(id) ON DELETE SET NULL,
  best_of INTEGER NOT NULL CHECK(best_of IN (1, 3, 5)),
  status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open', 'disputed', 'verified')),
  score_a INTEGER CHECK(score_a IS NULL OR score_a BETWEEN 0 AND 3),
  score_b INTEGER CHECK(score_b IS NULL OR score_b BETWEEN 0 AND 3),
  winner_team_id TEXT REFERENCES teams(id) ON DELETE SET NULL,
  verified_at TEXT,
  faceit_match_id TEXT CHECK(faceit_match_id IS NULL OR length(faceit_match_id) BETWEEN 6 AND 64),
  faceit_score_a INTEGER CHECK(faceit_score_a IS NULL OR faceit_score_a BETWEEN 0 AND 3),
  faceit_score_b INTEGER CHECK(faceit_score_b IS NULL OR faceit_score_b BETWEEN 0 AND 3),
  faceit_state TEXT CHECK(faceit_state IS NULL OR faceit_state IN ('finished', 'ongoing', 'scheduled')),
  faceit_source TEXT CHECK(faceit_source IS NULL OR faceit_source IN ('live', 'sandbox')),
  faceit_synced_at TEXT,
  next_match_id TEXT CHECK(next_match_id IS NULL OR length(next_match_id) BETWEEN 2 AND 80),
  next_slot TEXT CHECK(next_slot IS NULL OR next_slot IN ('a', 'b')),
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  CHECK(team_a_id IS NULL OR team_b_id IS NULL OR team_a_id <> team_b_id),
  CHECK((next_match_id IS NULL) = (next_slot IS NULL)),
  CHECK(status <> 'verified' OR (score_a IS NOT NULL AND score_b IS NOT NULL AND verified_at IS NOT NULL))
);
CREATE INDEX match_lobbies_tournament ON match_lobbies(tournament_id, status);
CREATE INDEX match_lobbies_recent ON match_lobbies(tournament_id, created_at DESC, match_id);

CREATE TABLE match_reports (
  match_id TEXT NOT NULL REFERENCES match_lobbies(match_id) ON DELETE CASCADE,
  team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  reporter_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  score_a INTEGER NOT NULL CHECK(score_a BETWEEN 0 AND 3),
  score_b INTEGER NOT NULL CHECK(score_b BETWEEN 0 AND 3),
  proof_screenshot_url TEXT CHECK(proof_screenshot_url IS NULL OR length(proof_screenshot_url) <= 2048),
  reported_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (match_id, team_id)
);

CREATE TABLE match_disputes (
  id TEXT PRIMARY KEY,
  match_id TEXT NOT NULL REFERENCES match_lobbies(match_id) ON DELETE CASCADE,
  team_id TEXT REFERENCES teams(id) ON DELETE SET NULL,
  opened_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  reason TEXT NOT NULL CHECK(length(reason) BETWEEN 3 AND 1000),
  proof_screenshot_url TEXT CHECK(proof_screenshot_url IS NULL OR length(proof_screenshot_url) <= 2048),
  status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open', 'resolved')),
  resolution_score_a INTEGER CHECK(resolution_score_a IS NULL OR resolution_score_a BETWEEN 0 AND 3),
  resolution_score_b INTEGER CHECK(resolution_score_b IS NULL OR resolution_score_b BETWEEN 0 AND 3),
  resolution_note TEXT CHECK(resolution_note IS NULL OR length(resolution_note) BETWEEN 3 AND 1000),
  resolved_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  resolved_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  CHECK((status = 'resolved') = (resolved_at IS NOT NULL))
);
CREATE UNIQUE INDEX match_disputes_open ON match_disputes(match_id) WHERE status = 'open';
CREATE INDEX match_disputes_status ON match_disputes(status, created_at DESC, id DESC);
CREATE INDEX match_disputes_match ON match_disputes(match_id, created_at DESC, id DESC);

CREATE INDEX tournament_checkins_opener ON tournament_checkins(opened_by);
CREATE INDEX tournament_registrations_actor ON tournament_registrations(registered_by);
CREATE INDEX match_lobbies_creator ON match_lobbies(created_by);
CREATE INDEX match_reports_actor ON match_reports(reporter_id);
CREATE INDEX match_disputes_opener ON match_disputes(opened_by);
CREATE INDEX match_disputes_resolver ON match_disputes(resolved_by);

CREATE TRIGGER erase_tournament_identity AFTER UPDATE OF deleted_at ON users
WHEN OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL
BEGIN
  UPDATE tournament_checkins SET opened_by = NULL WHERE opened_by = NEW.id;
  UPDATE tournament_registrations SET registered_by = NULL WHERE registered_by = NEW.id;
  UPDATE match_lobbies SET created_by = NULL WHERE created_by = NEW.id;
  UPDATE match_reports SET reporter_id = NULL WHERE reporter_id = NEW.id;
  UPDATE match_disputes SET opened_by = NULL WHERE opened_by = NEW.id;
  UPDATE match_disputes SET resolved_by = NULL WHERE resolved_by = NEW.id;
END;
