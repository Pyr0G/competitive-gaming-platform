CREATE TABLE report_holds (
  report_id TEXT PRIMARY KEY REFERENCES reports(id) ON DELETE CASCADE,
  reason TEXT NOT NULL CHECK (length(trim(reason)) BETWEEN 3 AND 500),
  reviewed_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  expires_at TEXT NOT NULL,
  CHECK (strftime('%Y-%m-%dT%H:%M:%fZ', reviewed_at) IS reviewed_at),
  CHECK (strftime('%Y-%m-%dT%H:%M:%fZ', expires_at) IS expires_at),
  CHECK (expires_at > reviewed_at AND expires_at <= strftime('%Y-%m-%dT%H:%M:%fZ', reviewed_at, '+90 days'))
);

CREATE INDEX reports_resolved_at ON reports(resolved_at, id) WHERE status = 'resolved';
CREATE INDEX admin_actions_report ON admin_actions(report_id) WHERE report_id IS NOT NULL;

CREATE VIEW expired_reports AS
SELECT r.id FROM reports r
WHERE r.status = 'resolved'
  AND r.resolved_at <= strftime('%Y-%m-%dT%H:%M:%fZ','now','-90 days')
  AND NOT EXISTS (
    SELECT 1 FROM report_holds h WHERE h.report_id = r.id
      AND h.expires_at > strftime('%Y-%m-%dT%H:%M:%fZ','now')
  );

CREATE TRIGGER erase_report_actions BEFORE DELETE ON reports
BEGIN
  DELETE FROM admin_actions WHERE report_id = OLD.id;
END;

CREATE TABLE privacy_requests (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('export','deletion','access')),
  reply_email TEXT NOT NULL COLLATE NOCASE CHECK (length(reply_email) BETWEEN 3 AND 254),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (reply_email, kind)
);
