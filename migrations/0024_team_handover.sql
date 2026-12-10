ALTER TABLE teams ADD COLUMN next_captain_id TEXT REFERENCES users(id);
UPDATE teams SET next_captain_id = captain_id;
DROP INDEX teams_captain;
ALTER TABLE teams DROP COLUMN captain_id;
ALTER TABLE teams RENAME COLUMN next_captain_id TO captain_id;
CREATE INDEX teams_captain ON teams(captain_id);

CREATE TABLE team_handover_offers (
  team_id TEXT PRIMARY KEY,
  nominee_id TEXT NOT NULL,
  offered_by TEXT NOT NULL REFERENCES users(id),
  offer_id TEXT NOT NULL UNIQUE,
  FOREIGN KEY(team_id, nominee_id) REFERENCES team_members(team_id, user_id) ON DELETE CASCADE
);
CREATE INDEX team_offers_nominee ON team_handover_offers(nominee_id, team_id);
CREATE INDEX team_offers_actor ON team_handover_offers(offered_by);

CREATE TRIGGER team_captain_changed AFTER UPDATE OF captain_id ON teams
WHEN OLD.captain_id IS NOT NEW.captain_id
BEGIN
  UPDATE team_members SET role = 'member' WHERE team_id = NEW.id AND user_id = OLD.captain_id;
  UPDATE team_members SET role = 'captain' WHERE team_id = NEW.id AND user_id = NEW.captain_id;
  DELETE FROM team_handover_offers WHERE team_id = NEW.id;
END;

CREATE TRIGGER delete_account_team_memberships AFTER UPDATE OF deleted_at ON users
WHEN OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL
BEGIN
  DELETE FROM teams WHERE
    (captain_id = NEW.id OR (captain_id IS NULL AND id IN (
      SELECT team_id FROM team_members WHERE user_id = NEW.id
    )))
    AND NOT EXISTS (SELECT 1 FROM team_members WHERE team_id = teams.id AND user_id <> NEW.id);
  UPDATE teams SET captain_id = NULL WHERE captain_id = NEW.id;
  DELETE FROM team_members WHERE user_id = NEW.id;
  DELETE FROM team_handover_offers WHERE offered_by = NEW.id;
END;
