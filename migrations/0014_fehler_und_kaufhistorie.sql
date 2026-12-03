-- Fehlerübersicht für Admins (Import, KI, D1, E-Mail, Push): kleine, gedrosselte Tabelle.
-- Gleiche Fehler (kind + code + path) innerhalb von 10 Minuten zählen hoch (count) statt neue Zeilen anzulegen, siehe worker/errors.ts.
-- at ist der Zeitpunkt des letzten Auftretens in Millisekunden. Aufbewahrung 30 Tage (täglicher Cron).
CREATE TABLE IF NOT EXISTS errors (
  id TEXT PRIMARY KEY,
  at INTEGER NOT NULL,
  kind TEXT NOT NULL,
  code TEXT NOT NULL DEFAULT '',
  message TEXT NOT NULL DEFAULT '',
  path TEXT NOT NULL DEFAULT '',
  user_id TEXT,
  count INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX IF NOT EXISTS idx_errors_at ON errors(at);
CREATE INDEX IF NOT EXISTS idx_errors_key ON errors(kind, code, path, at);
-- Aufräumen der Kaufhistorie (älter als 3 Jahre) im täglichen Cron: das Löschen braucht einen Index auf purchased_at.
CREATE INDEX IF NOT EXISTS idx_purchases_time ON purchases(purchased_at);
