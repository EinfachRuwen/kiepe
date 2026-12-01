-- Kiepe 0003: Bereichs-Reihenfolge pro Geschäft aus der Abhak-Reihenfolge lernen.
-- Wird von "wrangler d1 migrations apply" ausgeführt ODER von Kiepe beim ersten Aufruf selbst (worker/schema.ts).
-- Keine Semikolons in Kommentaren verwenden: die Selbst-Migration trennt Anweisungen am Semikolon.

-- In welchem Geschäft wurde gekauft (Liste hatte dieses Geschäft gewählt). Alte Käufe bleiben NULL.
ALTER TABLE purchases ADD COLUMN store_id TEXT;
CREATE INDEX IF NOT EXISTS idx_purchases_store ON purchases(store_id, purchased_at);

-- Lernen ein/aus pro Geschäft (Standard: an).
ALTER TABLE stores ADD COLUMN learn INTEGER NOT NULL DEFAULT 1;

-- Paarweise Beobachtungen: Bereich before_cat wurde in einem Einkauf n-mal vor Bereich after_cat abgehakt.
CREATE TABLE IF NOT EXISTS store_category_pairs (
  store_id TEXT NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
  before_cat TEXT NOT NULL,
  after_cat TEXT NOT NULL,
  n INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (store_id, before_cat, after_cat)
);
