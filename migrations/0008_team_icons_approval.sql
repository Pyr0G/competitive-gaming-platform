ALTER TABLE teams ADD COLUMN status TEXT NOT NULL DEFAULT 'pending'
  CHECK(status IN ('pending', 'approved', 'rejected'));
ALTER TABLE teams ADD COLUMN icon_pixels TEXT CHECK(
  icon_pixels IS NULL OR length(icon_pixels) = 5464
);
UPDATE teams SET status = 'approved';
CREATE INDEX teams_status_created ON teams(status, created_at DESC, id DESC);
