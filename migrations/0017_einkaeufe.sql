-- Einkäufe aus Kassenbons: ein Bon = ein Einkauf (Datum, Laden, Summe). Preise und Kaufverlauf zeigen auf ihren Bon,
-- damit Bon-Zeilen in Statistik, Nachkauf und Ausgaben zählen und sich ein Bon als Ganzes ansehen oder zurücknehmen lässt.
CREATE TABLE IF NOT EXISTS receipts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  list_id TEXT,
  store_id TEXT,
  bought_at INTEGER NOT NULL,
  total_cents INTEGER NOT NULL DEFAULT 0,
  lines INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_receipts_user ON receipts(user_id, bought_at);
ALTER TABLE prices ADD COLUMN receipt_id TEXT;
ALTER TABLE purchases ADD COLUMN receipt_id TEXT;
CREATE INDEX IF NOT EXISTS idx_prices_receipt ON prices(receipt_id);
CREATE INDEX IF NOT EXISTS idx_purchases_receipt ON purchases(receipt_id);
