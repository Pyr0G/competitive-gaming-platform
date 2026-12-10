CREATE INDEX moderation_log_team_status_revision ON moderation_log(team_id, id DESC)
WHERE action IN ('review', 'suspend', 'restore');
