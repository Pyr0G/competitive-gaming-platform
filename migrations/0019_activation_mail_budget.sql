CREATE TABLE activation_mail_budget (
  id INTEGER PRIMARY KEY,
  sent_at INTEGER NOT NULL
);
CREATE INDEX activation_mail_budget_time ON activation_mail_budget(sent_at);

INSERT INTO activation_mail_budget(sent_at)
SELECT expires_at - 86400 FROM account_email_challenges
WHERE kind = 'activation' AND expires_at > unixepoch();

CREATE TRIGGER account_email_activation_issued AFTER INSERT ON account_email_challenges
WHEN NEW.kind = 'activation'
BEGIN
  INSERT INTO activation_mail_budget(sent_at) VALUES (unixepoch());
END;
