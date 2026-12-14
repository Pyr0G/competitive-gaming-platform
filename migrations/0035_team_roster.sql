ALTER TABLE teams ADD COLUMN recruiting INTEGER NOT NULL DEFAULT 0 CHECK(recruiting IN (0,1));
ALTER TABLE team_members ADD COLUMN position TEXT NOT NULL DEFAULT 'starter' CHECK(position IN ('starter','substitute'));

WITH ranked AS (
  SELECT rowid AS member_id,
    row_number() OVER (PARTITION BY team_id ORDER BY role = 'captain' DESC, joined_at, user_id) AS slot
  FROM team_members
)
UPDATE team_members SET position = 'substitute' WHERE rowid IN (SELECT member_id FROM ranked WHERE slot > 5);

CREATE VIEW team_capacity AS
SELECT team_id, starter_space, substitute_space,
  CASE WHEN substitute_space >= 0 THEN max(0, starter_space) ELSE 0 END AS starter_places,
  CASE WHEN starter_space >= 0 THEN max(0, substitute_space) ELSE 0 END AS substitute_places
FROM (
  SELECT teams.id AS team_id,
    5 - (SELECT count(*) FROM team_members WHERE team_id = teams.id AND position = 'starter') AS starter_space,
    2 - (SELECT count(*) FROM team_members WHERE team_id = teams.id AND position = 'substitute') AS substitute_space
  FROM teams
);

CREATE TABLE team_invitations (
  team_id TEXT PRIMARY KEY NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  id TEXT NOT NULL UNIQUE,
  code_hash TEXT NOT NULL UNIQUE CHECK(length(code_hash) = 64),
  expires_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now','+7 days')),
  used_at TEXT
);

CREATE TRIGGER invalidate_team_invitation AFTER UPDATE OF captain_id, status, game, name, tag ON teams
WHEN OLD.captain_id IS NOT NEW.captain_id OR NEW.status <> 'approved' OR OLD.game IS NOT NEW.game
  OR OLD.name <> NEW.name OR OLD.tag <> NEW.tag
BEGIN
  DELETE FROM team_invitations WHERE team_id = NEW.id;
END;

CREATE TRIGGER invalidate_suspended_invitation AFTER INSERT ON team_moderation
WHEN NEW.status = 'suspended'
BEGIN
  DELETE FROM team_invitations WHERE team_id = NEW.team_id;
END;

CREATE TRIGGER invalidate_updated_suspension_invitation AFTER UPDATE ON team_moderation
WHEN NEW.status = 'suspended'
BEGIN
  DELETE FROM team_invitations WHERE team_id = NEW.team_id;
END;

CREATE TRIGGER invalidate_banned_captain_invitations AFTER UPDATE OF banned_at ON users
WHEN NEW.banned_at IS NOT NULL
BEGIN
  DELETE FROM team_invitations WHERE team_id IN (SELECT id FROM teams WHERE captain_id = NEW.id);
END;
