CREATE TABLE moderation_log_new (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor_id TEXT NOT NULL REFERENCES users(id),
  team_id TEXT,
  team_name TEXT NOT NULL,
  action TEXT NOT NULL CHECK(action IN ('edit', 'review', 'suspend', 'restore', 'alert', 'delete', 'handover')),
  reason TEXT NOT NULL CHECK(length(reason) BETWEEN 3 AND 1000),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  handover_offer_id TEXT UNIQUE,
  nominee_id TEXT REFERENCES users(id),
  CHECK ((action = 'handover') = (handover_offer_id IS NOT NULL)),
  CHECK ((action = 'handover') = (nominee_id IS NOT NULL))
);
INSERT INTO moderation_log_new(id, actor_id, team_id, team_name, action, reason, created_at)
SELECT id, actor_id, team_id, team_name, action, reason, created_at FROM moderation_log;
DROP TABLE moderation_log;
ALTER TABLE moderation_log_new RENAME TO moderation_log;
CREATE INDEX moderation_log_created ON moderation_log(id DESC);
CREATE INDEX moderation_log_team_status_revision ON moderation_log(team_id, id DESC)
WHERE action IN ('review', 'suspend', 'restore');

CREATE TABLE team_handover_outcomes (
  offer_id TEXT PRIMARY KEY NOT NULL REFERENCES moderation_log(handover_offer_id) ON DELETE CASCADE,
  outcome TEXT NOT NULL CHECK(outcome IN ('accepted', 'declined', 'cancelled')),
  decided_by TEXT REFERENCES users(id),
  decided_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

INSERT INTO moderation_log(actor_id,team_id,team_name,action,reason,handover_offer_id,nominee_id)
SELECT offers.offered_by,teams.id,teams.name,'handover',
  'Pending offer imported during migration. The original reason was not recorded.',
  offers.offer_id,offers.nominee_id
FROM team_handover_offers offers JOIN teams ON teams.id = offers.team_id
WHERE teams.captain_id IS NULL;

CREATE TRIGGER close_replaced_handover BEFORE UPDATE OF offer_id ON team_handover_offers
WHEN OLD.offer_id <> NEW.offer_id
BEGIN
  INSERT INTO team_handover_outcomes(offer_id, outcome, decided_by)
  SELECT handover_offer_id, 'cancelled', NEW.offered_by FROM moderation_log WHERE handover_offer_id = OLD.offer_id;
END;

CREATE TRIGGER close_removed_handover BEFORE DELETE ON team_handover_offers
BEGIN
  INSERT INTO team_handover_outcomes(offer_id, outcome, decided_by)
  SELECT handover_offer_id,
    CASE WHEN teams.captain_id = OLD.nominee_id THEN 'accepted' ELSE 'cancelled' END,
    CASE WHEN teams.captain_id = OLD.nominee_id THEN OLD.nominee_id END
  FROM moderation_log LEFT JOIN teams ON teams.id = OLD.team_id
  WHERE handover_offer_id = OLD.offer_id
  ON CONFLICT(offer_id) DO NOTHING;
END;
