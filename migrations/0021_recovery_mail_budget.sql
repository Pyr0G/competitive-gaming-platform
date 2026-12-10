CREATE TABLE recovery_mail_budget (
  id INTEGER PRIMARY KEY,
  user_id TEXT NOT NULL,
  sent_at INTEGER NOT NULL
);
CREATE INDEX recovery_mail_budget_time ON recovery_mail_budget(sent_at);
CREATE INDEX recovery_mail_budget_user_time ON recovery_mail_budget(user_id, sent_at);

INSERT INTO recovery_mail_budget(user_id, sent_at)
SELECT user_id, expires_at - 900 FROM account_email_challenges
WHERE kind = 'recovery' AND expires_at - 900 > unixepoch() - 86400;

CREATE TRIGGER account_email_recovery_issued AFTER INSERT ON account_email_challenges
WHEN NEW.kind = 'recovery'
BEGIN
  INSERT INTO recovery_mail_budget(user_id, sent_at) VALUES (NEW.user_id, unixepoch());
END;
