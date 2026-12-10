DROP INDEX team_alerts_open;
CREATE INDEX team_alerts_open ON team_alerts(team_id, created_at DESC, id DESC) WHERE acknowledged_at IS NULL;
