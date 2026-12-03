-- Erweiterungen: eigene Erweiterungen pro Konto (Manifest als JSON), siehe docs/ERWEITERUNGEN.md.
-- Eine Erweiterung bekommt ein eigenes API-Token (api_tokens.extension_id), das nur die Rechte aus dem Manifest hat,
-- und auf Wunsch Webhooks (mit HMAC-Signatur, Schlüssel in "secret").
CREATE TABLE IF NOT EXISTS extensions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  ext_id TEXT NOT NULL,
  name TEXT NOT NULL,
  version TEXT NOT NULL DEFAULT '',
  manifest TEXT NOT NULL,
  permissions TEXT NOT NULL DEFAULT '',
  events TEXT NOT NULL DEFAULT '',
  source_url TEXT,
  enabled INTEGER NOT NULL DEFAULT 1,
  secret TEXT,
  connect_code_hash TEXT,
  connect_expires_at INTEGER,
  connected_at INTEGER,
  last_delivery_at INTEGER,
  last_status INTEGER,
  last_error TEXT,
  failures INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (user_id, ext_id)
);
CREATE INDEX IF NOT EXISTS idx_extensions_connect ON extensions(connect_code_hash);
ALTER TABLE api_tokens ADD COLUMN extension_id TEXT;
CREATE INDEX IF NOT EXISTS idx_api_tokens_extension ON api_tokens(extension_id);
