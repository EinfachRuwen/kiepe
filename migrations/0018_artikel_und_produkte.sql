-- Artikel und Produkte (docs/konzept/ARTIKEL-UND-PRODUKTE.md).
-- Artikel = das eigene Wort („Wasser“), Produkt = was im Regal steht („Saskia Mineralwasser Medium“), Alias = Bon-Text je Händler.
-- owner_id ist der Haushalt ('h:<id>') oder die Person ('u:<id>'). IDs sind aus dem Inhalt abgeleitet (gleiche Eingabe, gleiche ID).
CREATE TABLE IF NOT EXISTS articles (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  name TEXT NOT NULL,
  norm TEXT NOT NULL,
  catalog_id TEXT,
  aliases TEXT NOT NULL DEFAULT '[]',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_articles_owner_norm ON articles(owner_id, norm);
CREATE TABLE IF NOT EXISTS products (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  store_key TEXT NOT NULL,
  name TEXT NOT NULL,
  catalog_id TEXT,
  article_id TEXT,
  article_source TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_products_owner_store ON products(owner_id, store_key);
CREATE INDEX IF NOT EXISTS idx_products_article ON products(article_id);
CREATE TABLE IF NOT EXISTS product_aliases (
  owner_id TEXT NOT NULL,
  store_key TEXT NOT NULL,
  text_key TEXT NOT NULL,
  product_id TEXT NOT NULL,
  PRIMARY KEY (owner_id, store_key, text_key)
);
CREATE INDEX IF NOT EXISTS idx_product_aliases_product ON product_aliases(product_id);
ALTER TABLE receipt_lines ADD COLUMN raw_text TEXT;
ALTER TABLE receipt_lines ADD COLUMN kind TEXT NOT NULL DEFAULT 'product';
ALTER TABLE receipt_lines ADD COLUMN net_cents INTEGER;
ALTER TABLE receipt_lines ADD COLUMN product_id TEXT;
ALTER TABLE purchases ADD COLUMN product_id TEXT;
ALTER TABLE prices ADD COLUMN product_id TEXT;
CREATE INDEX IF NOT EXISTS idx_purchases_product ON purchases(product_id);
CREATE INDEX IF NOT EXISTS idx_prices_product ON prices(product_id);
CREATE INDEX IF NOT EXISTS idx_receipt_lines_product ON receipt_lines(product_id);
