CREATE INDEX moderation_team_deletions ON moderation_log(team_id) WHERE action = 'delete';

ALTER TABLE moderation_log ADD COLUMN edited_tag TEXT;

CREATE TABLE lineup_identity_corrections (
  event_id TEXT NOT NULL,
  team_id TEXT NOT NULL,
  name TEXT NOT NULL,
  tag TEXT NOT NULL,
  PRIMARY KEY(event_id, team_id),
  FOREIGN KEY(event_id, team_id) REFERENCES lineup_team_snapshots(event_id, team_id) ON DELETE CASCADE
);

INSERT INTO lineup_identity_corrections(event_id, team_id, name, tag)
SELECT x.event_id, x.team_id, COALESCE(t.name, ar.name, '—'), COALESCE(t.tag, ar.tag, '—')
FROM lineup_team_snapshots x
LEFT JOIN teams t ON t.id = x.team_id AND t.status = 'approved'
LEFT JOIN team_archives ar ON ar.id = x.team_id AND ar.published = 1
WHERE EXISTS (
  SELECT 1 FROM moderation_log
  WHERE team_id = x.team_id AND action = 'edit' AND id > x.edit_revision
);

CREATE VIEW lineup_identities AS
SELECT x.event_id, x.team_id, COALESCE(c.name, x.name) AS name, COALESCE(c.tag, x.tag) AS tag
FROM lineup_team_snapshots x
LEFT JOIN lineup_identity_corrections c ON c.event_id = x.event_id AND c.team_id = x.team_id;

CREATE TRIGGER correct_lineup_identities AFTER INSERT ON moderation_log
WHEN NEW.action = 'edit' AND NEW.edited_tag IS NOT NULL
BEGIN
  INSERT INTO lineup_identity_corrections(event_id, team_id, name, tag)
  SELECT i.event_id, i.team_id,
    CASE WHEN i.name = t.name THEN NEW.team_name ELSE i.name END,
    CASE WHEN i.tag = t.tag THEN NEW.edited_tag ELSE i.tag END
  FROM lineup_identities i JOIN teams t ON t.id = i.team_id
  WHERE i.team_id = NEW.team_id AND (
    (i.name = t.name AND t.name <> NEW.team_name) OR
    (i.tag = t.tag AND t.tag <> NEW.edited_tag)
  )
  ON CONFLICT(event_id, team_id) DO UPDATE SET name = excluded.name, tag = excluded.tag;
END;
