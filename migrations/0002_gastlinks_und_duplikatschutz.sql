-- Kiepe 0002: Duplikatschutz für Artikel, Idempotenz-Schlüssel und Gast-Links.
-- Wird von "wrangler d1 migrations apply" ausgeführt ODER von Kiepe beim ersten Aufruf selbst (worker/schema.ts).
-- Keine Semikolons in Kommentaren verwenden: die Selbst-Migration trennt Anweisungen am Semikolon.

-- Normalisierter Artikelname. Alte Zeilen bleiben NULL und werden von Kiepe beim nächsten Laden der Liste
-- nachgetragen (dabei werden bestehende Doppel zusammengeführt). NULL-Werte verletzen den UNIQUE-Index nicht.
ALTER TABLE list_items ADD COLUMN norm TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_items_norm ON list_items(list_id, norm);

-- Idempotenz: wiederholt gesendete Anfragen (Doppelklick, Offline-Warteschlange, Netzabbruch) werden ignoriert.
CREATE TABLE IF NOT EXISTS idempotency_keys (
  key TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL
);

-- Gast-Links: Liste ohne Konto öffnen. Gespeichert wird nur der SHA-256-Hash des Tokens.
CREATE TABLE IF NOT EXISTS guest_links (
  id TEXT PRIMARY KEY,
  list_id TEXT NOT NULL REFERENCES lists(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  label TEXT NOT NULL DEFAULT '',
  permission TEXT NOT NULL DEFAULT 'check',
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER,
  revoked INTEGER NOT NULL DEFAULT 0,
  last_used_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_guest_links_list ON guest_links(list_id);
