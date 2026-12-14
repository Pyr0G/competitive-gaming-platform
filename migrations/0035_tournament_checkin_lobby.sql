CREATE TABLE tournament_checkins (
  tournament_id TEXT PRIMARY KEY CHECK(length(tournament_id) BETWEEN 2 AND 48),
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
  status TEXT NOT NULL CHECK(status IN ('registered', 'checked_in', 'waitlist', 'disqualified_noshow')),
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

CREATE TABLE match_lobbies (
  match_id TEXT PRIMARY KEY CHECK(length(match_id) BETWEEN 2 AND 80),
  tournament_id TEXT NOT NULL CHECK(length(tournament_id) BETWEEN 2 AND 48),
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
