CREATE TABLE admin_actions_new (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor_id TEXT NOT NULL REFERENCES users(id),
  target_user_id TEXT REFERENCES users(id),
  report_id TEXT REFERENCES reports(id),
  team_id TEXT,
  team_name TEXT CHECK(length(team_name) BETWEEN 3 AND 32),
  team_tag TEXT CHECK(length(team_tag) BETWEEN 2 AND 5),
  action TEXT NOT NULL,
  reason TEXT CHECK(length(reason) BETWEEN 3 AND 1000),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  CHECK (
    (action IN ('approve_team', 'reject_team') AND team_id IS NOT NULL AND team_name IS NOT NULL AND team_tag IS NOT NULL
      AND target_user_id IS NULL AND report_id IS NULL AND reason IS NULL)
    OR
    (action IN ('ban', 'unban', 'resolve_report', 'review_notice') AND team_id IS NULL AND team_name IS NULL
      AND team_tag IS NULL AND reason IS NOT NULL)
  )
);
INSERT INTO admin_actions_new(id, actor_id, target_user_id, report_id, team_id, team_name, team_tag, action, reason, created_at)
SELECT id, actor_id, target_user_id, report_id, team_id, team_name, team_tag, action, reason, created_at FROM admin_actions;
DROP TABLE admin_actions;
ALTER TABLE admin_actions_new RENAME TO admin_actions;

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
