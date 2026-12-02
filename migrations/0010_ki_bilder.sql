-- Kiepe 0010: Verbrauch von Workers AI pro Tag, Person und Art (für die selbst anpassenden Limits der KI-Bilder).
-- Keine Semikolons in Kommentaren verwenden: die Selbst-Migration trennt Anweisungen am Semikolon.
CREATE TABLE IF NOT EXISTS ai_usage (
  day TEXT NOT NULL,
  user_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  calls INTEGER NOT NULL DEFAULT 0,
  neurons REAL NOT NULL DEFAULT 0,
  PRIMARY KEY (day, user_id, kind)
);
CREATE INDEX IF NOT EXISTS idx_ai_usage_kind ON ai_usage(kind, day);
