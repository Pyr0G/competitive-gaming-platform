ALTER TABLE users ADD COLUMN tombstone_retry_at TEXT;

CREATE VIEW account_tombstone_schedule AS
SELECT id, COALESCE(tombstone_retry_at, strftime('%Y-%m-%dT%H:%M:%fZ', deleted_at, '+30 days')) AS due_at
FROM users WHERE deleted_at IS NOT NULL;

CREATE INDEX users_tombstone_schedule ON users(
  COALESCE(tombstone_retry_at, strftime('%Y-%m-%dT%H:%M:%fZ', deleted_at, '+30 days')), id
) WHERE deleted_at IS NOT NULL;

CREATE INDEX reports_reported_user ON reports(reported_user_id);
CREATE INDEX reports_resolver ON reports(resolved_by) WHERE resolved_by IS NOT NULL;
CREATE INDEX posts_author ON posts(author_id);
CREATE INDEX admin_actions_actor ON admin_actions(actor_id);
CREATE INDEX admin_actions_target ON admin_actions(target_user_id) WHERE target_user_id IS NOT NULL;
CREATE INDEX team_moderation_updater ON team_moderation(updated_by);
CREATE INDEX team_alerts_sender ON team_alerts(sender_id);
CREATE INDEX team_alerts_acknowledger ON team_alerts(acknowledged_by) WHERE acknowledged_by IS NOT NULL;
CREATE INDEX local_email_outbox_owner ON local_email_outbox(user_id) WHERE user_id IS NOT NULL;
CREATE INDEX faceit_privacy_sanction ON faceit_privacy_reservations(sanction_user_id) WHERE sanction_user_id IS NOT NULL;
CREATE INDEX moderation_log_actor ON moderation_log(actor_id);
CREATE INDEX moderation_log_nominee ON moderation_log(nominee_id) WHERE nominee_id IS NOT NULL;
CREATE INDEX team_handover_decider ON team_handover_outcomes(decided_by) WHERE decided_by IS NOT NULL;

CREATE VIEW unreferenced_account_tombstones AS
SELECT u.id FROM users u
WHERE u.deleted_at <= strftime('%Y-%m-%dT%H:%M:%fZ','now','-30 days')
  AND NOT EXISTS (SELECT 1 FROM conversations WHERE user_low = u.id OR user_high = u.id)
  AND NOT EXISTS (SELECT 1 FROM messages WHERE sender_id = u.id)
  AND NOT EXISTS (SELECT 1 FROM reports WHERE reporter_id = u.id OR reported_user_id = u.id OR resolved_by = u.id)
  AND NOT EXISTS (SELECT 1 FROM admin_actions WHERE actor_id = u.id OR target_user_id = u.id)
  AND NOT EXISTS (SELECT 1 FROM posts WHERE author_id = u.id)
  AND NOT EXISTS (SELECT 1 FROM faceit_privacy_reservations WHERE sanction_user_id = u.id)
  AND NOT EXISTS (SELECT 1 FROM moderation_log WHERE actor_id = u.id OR nominee_id = u.id)
  AND NOT EXISTS (SELECT 1 FROM team_moderation WHERE updated_by = u.id)
  AND NOT EXISTS (SELECT 1 FROM team_alerts WHERE sender_id = u.id OR acknowledged_by = u.id)
  AND NOT EXISTS (SELECT 1 FROM team_handover_outcomes WHERE decided_by = u.id)
  AND NOT EXISTS (SELECT 1 FROM team_handover_offers WHERE offered_by = u.id)
  AND NOT EXISTS (SELECT 1 FROM teams WHERE captain_id = u.id)
  AND NOT EXISTS (SELECT 1 FROM team_members WHERE user_id = u.id)
  AND NOT EXISTS (SELECT 1 FROM player_reviews WHERE actor_id = u.id OR target_user_id = u.id)
  AND NOT EXISTS (SELECT 1 FROM faceit_links WHERE user_id = u.id)
  AND NOT EXISTS (SELECT 1 FROM faceit_link_requests WHERE user_id = u.id)
  AND NOT EXISTS (SELECT 1 FROM local_email_outbox WHERE user_id = u.id)
  AND NOT EXISTS (SELECT 1 FROM account_email_challenges WHERE user_id = u.id)
  AND NOT EXISTS (SELECT 1 FROM sessions WHERE user_id = u.id)
  AND NOT EXISTS (SELECT 1 FROM blocks WHERE blocker_id = u.id OR blocked_id = u.id)
  AND NOT EXISTS (SELECT 1 FROM conversation_reads WHERE user_id = u.id);
