ALTER TABLE posts ADD COLUMN tag TEXT NOT NULL DEFAULT 'update'
  CHECK(tag IN ('update', 'tournament', 'patch', 'announcement'));
ALTER TABLE posts ADD COLUMN cover TEXT NOT NULL DEFAULT 'hex'
  CHECK(cover IN ('tactical', 'hex', 'arena', 'radar'));
