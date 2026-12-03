-- Preise aus Kassenbons (und von Hand): pro Person, Artikel und Laden, damit Preisentwicklung und letzter Preis sichtbar werden.
-- price_cents ist der Preis je Stück bzw. Packung, quantity_text die Menge laut Bon. bought_at ist der Einkaufstag in Millisekunden.
CREATE TABLE IF NOT EXISTS prices (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  list_id TEXT,
  store_id TEXT,
  name TEXT NOT NULL,
  norm TEXT NOT NULL,
  catalog_id TEXT,
  price_cents INTEGER NOT NULL,
  quantity_text TEXT NOT NULL DEFAULT '',
  bought_at INTEGER NOT NULL,
  source TEXT NOT NULL DEFAULT 'receipt'
);
CREATE INDEX IF NOT EXISTS idx_prices_user_norm ON prices(user_id, norm, bought_at);
CREATE INDEX IF NOT EXISTS idx_prices_store ON prices(store_id, bought_at);
