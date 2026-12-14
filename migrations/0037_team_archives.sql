CREATE TABLE team_archives (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  tag TEXT NOT NULL,
  game TEXT,
  created_at TEXT NOT NULL,
  closed_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  published INTEGER NOT NULL CHECK (published IN (0, 1))
);

CREATE TABLE archived_team_members (
  team_id TEXT NOT NULL REFERENCES team_archives(id) ON DELETE CASCADE,
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  role TEXT NOT NULL,
  position TEXT NOT NULL,
  joined_at TEXT NOT NULL,
  UNIQUE (team_id, user_id)
);
CREATE INDEX archived_team_player ON archived_team_members(user_id);

DROP VIEW privacy_export_team_memberships;
CREATE VIEW privacy_export_team_memberships AS
WITH memberships AS (
  SELECT m.user_id AS owner_id, m.rowid AS row_id, t.name, t.tag, t.game, m.role, m.position, m.joined_at AS joinedAt,
    t.captain_id = m.user_id OR (t.status = 'approved' AND NOT EXISTS (
      SELECT 1 FROM current_team_moderation WHERE team_id = t.id AND status = 'suspended'
    )) AS visible
  FROM team_members m JOIN teams t ON m.team_id = t.id
)
SELECT owner_id, row_id, CASE WHEN visible THEN name END AS name, CASE WHEN visible THEN tag END AS tag,
  game, role, position, joinedAt
FROM memberships;

CREATE TRIGGER archive_team BEFORE DELETE ON teams
BEGIN
  INSERT INTO team_archives (id, name, tag, game, created_at, published)
  VALUES (OLD.id, OLD.name, OLD.tag, OLD.game, OLD.created_at,
    OLD.status = 'approved'
    AND NOT EXISTS (SELECT 1 FROM current_team_moderation WHERE team_id = OLD.id)
    AND NOT EXISTS (SELECT 1 FROM moderation_log WHERE team_id = OLD.id AND action = 'delete'));
  INSERT INTO archived_team_members (team_id, user_id, role, position, joined_at)
  SELECT team_id, CASE WHEN users.deleted_at IS NULL THEN user_id END, role, position, joined_at
  FROM team_members JOIN users ON users.id = team_members.user_id WHERE team_id = OLD.id;
END;

CREATE TRIGGER anonymize_archived_members AFTER UPDATE OF deleted_at ON users
WHEN OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL
BEGIN
  UPDATE archived_team_members SET user_id = NULL WHERE user_id = NEW.id;
END;

CREATE TRIGGER close_empty_frozen_team AFTER DELETE ON team_members
WHEN EXISTS (SELECT 1 FROM teams WHERE id = OLD.team_id AND captain_id IS NULL)
 AND NOT EXISTS (SELECT 1 FROM team_members WHERE team_id = OLD.team_id)
BEGIN
  DELETE FROM teams WHERE id = OLD.team_id;
END;
