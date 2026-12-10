ALTER TABLE users ADD COLUMN email_verified_at TEXT;

CREATE TABLE account_email_challenges (
  token_hash TEXT PRIMARY KEY NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('activation', 'recovery', 'confirm-email')),
  email TEXT NOT NULL,
  email_key TEXT NOT NULL,
  user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
  session_hash TEXT REFERENCES sessions(token_hash) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL,
  CHECK((kind = 'activation') = (user_id IS NULL)),
  CHECK((kind = 'confirm-email') = (session_hash IS NOT NULL))
);
CREATE INDEX account_email_challenges_expiry ON account_email_challenges(expires_at);
CREATE INDEX account_email_challenges_user ON account_email_challenges(user_id);
CREATE INDEX account_email_challenges_session ON account_email_challenges(session_hash);
CREATE INDEX account_email_challenges_address ON account_email_challenges(email_key);
CREATE UNIQUE INDEX account_email_change_user ON account_email_challenges(user_id) WHERE kind = 'confirm-email';

CREATE TRIGGER account_email_registered AFTER INSERT ON users
BEGIN
  DELETE FROM account_email_challenges WHERE email_key = NEW.email_key AND kind = 'activation';
END;

CREATE TRIGGER account_email_security_changed AFTER UPDATE OF password_hash, email_key, email_verified_at, banned_at ON users
WHEN NEW.password_hash IS NOT OLD.password_hash OR NEW.email_key IS NOT OLD.email_key
  OR NEW.email_verified_at IS NOT OLD.email_verified_at OR NEW.banned_at IS NOT OLD.banned_at
BEGIN
  DELETE FROM account_email_challenges WHERE user_id = NEW.id;
  DELETE FROM account_email_challenges WHERE kind = 'activation' AND email_key = NEW.email_key;
END;
