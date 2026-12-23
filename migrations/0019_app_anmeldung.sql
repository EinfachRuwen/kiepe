-- Anmeldung der Kiepe-App per OAuth 2.1 (docs/APP.md).
-- Einmal-Codes: „code“ aus der Zustimmungsseite (PKCE), „connect“ aus dem QR-Code in den Einstellungen. Gespeichert wird nur der Hash.
CREATE TABLE IF NOT EXISTS oauth_codes (
  code_hash TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  client_id TEXT NOT NULL,
  redirect_uri TEXT,
  challenge TEXT,
  scopes TEXT NOT NULL,
  login_id TEXT,
  used INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_oauth_codes_expires ON oauth_codes(expires_at);
-- Eine Zeile je angemeldetem Gerät. salt + vorheriges Refresh-Token ergeben das aktuelle Tokenpaar (siehe worker/oauth.ts).
CREATE TABLE IF NOT EXISTS app_logins (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  client_id TEXT NOT NULL,
  device TEXT NOT NULL,
  platform TEXT NOT NULL DEFAULT '',
  scopes TEXT NOT NULL,
  access_hash TEXT NOT NULL,
  access_expires_at INTEGER NOT NULL,
  refresh_hash TEXT NOT NULL,
  prev_refresh_hash TEXT,
  salt TEXT NOT NULL,
  rotated_at INTEGER NOT NULL,
  confirmed INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  last_used_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_app_logins_access ON app_logins(access_hash);
CREATE UNIQUE INDEX IF NOT EXISTS idx_app_logins_refresh ON app_logins(refresh_hash);
CREATE INDEX IF NOT EXISTS idx_app_logins_prev ON app_logins(prev_refresh_hash);
CREATE INDEX IF NOT EXISTS idx_app_logins_user ON app_logins(user_id);
-- Mitteilungen zum Abholen: selbst installierte Apps bekommen keinen Push von Apple oder Google.
CREATE TABLE IF NOT EXISTS app_inbox (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  payload TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_app_inbox_user ON app_inbox(user_id, seq);
CREATE INDEX IF NOT EXISTS idx_app_inbox_time ON app_inbox(created_at);
