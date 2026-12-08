CREATE TABLE player_reviews (
  id TEXT PRIMARY KEY,
  actor_id TEXT NOT NULL REFERENCES users(id),
  target_user_id TEXT NOT NULL REFERENCES users(id),
  meeting_at TEXT NOT NULL CHECK(length(meeting_at) BETWEEN 10 AND 64),
  message TEXT NOT NULL CHECK(length(message) BETWEEN 3 AND 1000),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX player_reviews_target ON player_reviews(target_user_id, created_at DESC);
CREATE INDEX player_reviews_actor ON player_reviews(actor_id, created_at DESC);

CREATE TABLE admin_actions_new (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor_id TEXT NOT NULL REFERENCES users(id),
  target_user_id TEXT REFERENCES users(id),
  report_id TEXT REFERENCES reports(id),
  action TEXT NOT NULL CHECK(action IN ('ban', 'unban', 'resolve_report', 'review_notice')),
  reason TEXT NOT NULL CHECK(length(reason) BETWEEN 3 AND 1000),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
INSERT INTO admin_actions_new(id, actor_id, target_user_id, report_id, action, reason, created_at)
SELECT id, actor_id, target_user_id, report_id, action, reason, created_at FROM admin_actions;
DROP TABLE admin_actions;
ALTER TABLE admin_actions_new RENAME TO admin_actions;
