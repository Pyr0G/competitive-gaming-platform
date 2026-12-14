ALTER TABLE teams ADD COLUMN settings_revision INTEGER NOT NULL DEFAULT 0;

CREATE TRIGGER advance_team_settings_revision AFTER UPDATE OF name, tag, game, icon_pixels ON teams
BEGIN
  UPDATE teams SET settings_revision = OLD.settings_revision + 1 WHERE id = NEW.id;
END;
