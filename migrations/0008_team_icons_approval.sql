ALTER TABLE teams ADD COLUMN status TEXT NOT NULL DEFAULT 'pending'
  CHECK(status IN ('pending', 'approved', 'rejected'));
ALTER TABLE teams ADD COLUMN icon_url TEXT CHECK(
  icon_url IS NULL
  OR (
    length(icon_url) BETWEEN 12 AND 500
    AND icon_url LIKE 'https://%'
  )
);
UPDATE teams SET status = 'approved';
CREATE INDEX teams_status_created ON teams(status, created_at DESC, id DESC);
