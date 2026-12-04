-- Bons und Einkäufe: ein Bon = ein Einkauf (Datum, Laden/Händler, Summe, Original als Foto/PDF). Lebensmittel-Bons zählen
-- zusätzlich in Preisen und Kaufverlauf (receipt_id), damit Statistik, Nachkauf und Ausgaben sie sehen; andere Bons
-- (Drogerie, Baumarkt, Elektronik) liegen nur in der Ablage, mit Umtausch- und Garantiefrist.
CREATE TABLE IF NOT EXISTS receipts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  list_id TEXT,
  store_id TEXT,
  bought_at INTEGER NOT NULL,
  total_cents INTEGER NOT NULL DEFAULT 0,
  lines INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  kind TEXT NOT NULL DEFAULT 'groceries',
  merchant TEXT NOT NULL DEFAULT '',
  file_id TEXT,
  source TEXT NOT NULL DEFAULT 'scan',
  external_id TEXT,
  return_until TEXT,
  warranty_until TEXT,
  note TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_receipts_user ON receipts(user_id, bought_at);
CREATE UNIQUE INDEX IF NOT EXISTS idx_receipts_external ON receipts(user_id, external_id) WHERE external_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_receipts_file ON receipts(file_id) WHERE file_id IS NOT NULL;
CREATE TABLE IF NOT EXISTS receipt_lines (
  id TEXT PRIMARY KEY,
  receipt_id TEXT NOT NULL REFERENCES receipts(id) ON DELETE CASCADE,
  pos INTEGER NOT NULL,
  name TEXT NOT NULL,
  price_cents INTEGER NOT NULL,
  quantity INTEGER
);
CREATE INDEX IF NOT EXISTS idx_receipt_lines_receipt ON receipt_lines(receipt_id, pos);
ALTER TABLE prices ADD COLUMN receipt_id TEXT;
ALTER TABLE purchases ADD COLUMN receipt_id TEXT;
CREATE INDEX IF NOT EXISTS idx_prices_receipt ON prices(receipt_id);
CREATE INDEX IF NOT EXISTS idx_purchases_receipt ON purchases(receipt_id);
