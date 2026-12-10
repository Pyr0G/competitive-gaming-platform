DROP TRIGGER account_email_recovery_issued;

CREATE TABLE recovery_request_budget (
  id TEXT PRIMARY KEY NOT NULL DEFAULT (lower(hex(randomblob(16)))),
  source_key TEXT,
  user_id TEXT,
  sent_at INTEGER NOT NULL
);
INSERT INTO recovery_request_budget(id, user_id, sent_at)
SELECT id, user_id, sent_at FROM recovery_mail_budget;
DROP TABLE recovery_mail_budget;
ALTER TABLE recovery_request_budget RENAME TO recovery_mail_budget;
CREATE INDEX recovery_mail_budget_time ON recovery_mail_budget(sent_at);
CREATE INDEX recovery_mail_budget_user_time ON recovery_mail_budget(user_id, sent_at);
CREATE INDEX recovery_mail_budget_source_time ON recovery_mail_budget(source_key, sent_at);

CREATE TRIGGER account_email_recovery_issued AFTER INSERT ON account_email_challenges
WHEN NEW.kind = 'recovery'
BEGIN
  INSERT INTO recovery_mail_budget(id, user_id, sent_at)
  VALUES (NEW.token_hash, NEW.user_id, unixepoch())
  ON CONFLICT(id) DO UPDATE SET user_id = excluded.user_id;
END;
