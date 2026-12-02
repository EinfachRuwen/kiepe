-- Icon von Hand gewählt (1) oder automatisch vergeben (0). NULL = Bestand von vor dieser Version:
-- Kiepe ordnet ihn beim Anzeigen und beim Zurücksetzen anhand des gespeicherten Icons ein.
ALTER TABLE list_items ADD COLUMN icon_manual INTEGER;
