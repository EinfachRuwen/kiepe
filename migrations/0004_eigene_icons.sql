-- Kiepe 0004: eigene Icons (hochgeladen in der App oder per MCP angelegt).
-- Keine Semikolons in Kommentaren verwenden: die Selbst-Migration trennt Anweisungen am Semikolon.
CREATE TABLE IF NOT EXISTS custom_icons (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  norm TEXT,
  mime TEXT NOT NULL,
  data TEXT NOT NULL,
  bytes INTEGER NOT NULL,
  source TEXT NOT NULL DEFAULT 'app',
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_custom_icons_user ON custom_icons(user_id, norm);
