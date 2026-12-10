CREATE TABLE admin_actions_new (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor_id TEXT NOT NULL REFERENCES users(id),
  target_user_id TEXT REFERENCES users(id),
  report_id TEXT REFERENCES reports(id),
  team_id TEXT REFERENCES teams(id),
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
INSERT INTO admin_actions_new(id, actor_id, target_user_id, report_id, action, reason, created_at)
SELECT id, actor_id, target_user_id, report_id, action, reason, created_at FROM admin_actions;
DROP TABLE admin_actions;
ALTER TABLE admin_actions_new RENAME TO admin_actions;
