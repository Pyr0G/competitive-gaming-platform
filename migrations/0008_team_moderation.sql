CREATE TABLE team_moderation (
  team_id TEXT PRIMARY KEY REFERENCES teams(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK(status IN ('review', 'suspended')),
  reason TEXT NOT NULL CHECK(length(reason) BETWEEN 3 AND 1000),
  updated_by TEXT NOT NULL REFERENCES users(id),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX team_moderation_status ON team_moderation(status);

CREATE TABLE team_alerts (
  id TEXT PRIMARY KEY,
  team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  sender_id TEXT NOT NULL REFERENCES users(id),
  template TEXT NOT NULL CHECK(template IN ('rename', 'logo', 'roster', 'conduct', 'custom')),
  message TEXT NOT NULL CHECK(length(message) BETWEEN 10 AND 600),
  deadline_at TEXT NOT NULL,
  acknowledged_at TEXT,
  acknowledged_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX team_alerts_team ON team_alerts(team_id, created_at DESC, id DESC);
CREATE INDEX team_alerts_open ON team_alerts(team_id) WHERE acknowledged_at IS NULL;

CREATE TABLE moderation_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor_id TEXT NOT NULL REFERENCES users(id),
  team_id TEXT,
  team_name TEXT NOT NULL,
  action TEXT NOT NULL CHECK(action IN ('edit', 'review', 'suspend', 'restore', 'alert', 'delete')),
  reason TEXT NOT NULL CHECK(length(reason) BETWEEN 3 AND 1000),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX moderation_log_created ON moderation_log(id DESC);
