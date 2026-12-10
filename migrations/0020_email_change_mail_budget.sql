CREATE TABLE email_change_mail_budget (
  id TEXT PRIMARY KEY NOT NULL DEFAULT (lower(hex(randomblob(16)))),
  user_id TEXT NOT NULL,
  sent_at INTEGER NOT NULL
);
CREATE INDEX email_change_mail_budget_time ON email_change_mail_budget(sent_at);
CREATE INDEX email_change_mail_budget_user_time ON email_change_mail_budget(user_id, sent_at);

INSERT INTO email_change_mail_budget(user_id, sent_at)
SELECT user_id, expires_at - 1800 FROM account_email_challenges
WHERE kind = 'confirm-email' AND expires_at > unixepoch();
