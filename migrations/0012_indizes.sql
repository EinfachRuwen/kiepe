-- Weniger gelesene Zeilen: Indizes für Abfragen, die bisher die ganze Tabelle durchsucht haben.
-- D1 (Free) zählt jede gelesene Zeile, auch beim Durchsuchen ohne Index. Nur CREATE INDEX IF NOT EXISTS, keine Daten werden geändert.

-- Listen: Änderungsstand einer Liste in einer Zeile ermitteln (ETag und 304 beim Nachladen)
CREATE INDEX IF NOT EXISTS idx_items_list_upd ON list_items(list_id, updated_at);
-- Fotos: Aufräumen und Rechteprüfung ohne Durchsuchen aller Artikel
CREATE INDEX IF NOT EXISTS idx_items_photo ON list_items(photo_id) WHERE photo_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_recipe_photos_photo ON recipe_photos(photo_id);
CREATE INDEX IF NOT EXISTS idx_photos_cleanup ON photos(r2, created_at);
CREATE INDEX IF NOT EXISTS idx_photos_user ON photos(user_id);
-- Rezepte: Dubletten-Prüfung beim Import (Kochbuch plus Quell-Adresse)
CREATE INDEX IF NOT EXISTS idx_recipes_source ON recipes(cookbook_id, source_url);
-- Essensplan: Rezept löschen, Tagesabfrage (Erinnerungen), Kochbuch wechseln
CREATE INDEX IF NOT EXISTS idx_meal_recipe ON meal_plan(recipe_id);
CREATE INDEX IF NOT EXISTS idx_meal_day ON meal_plan(day);
CREATE INDEX IF NOT EXISTS idx_meal_cookbook ON meal_plan(cookbook_id);
-- Geschäfte: werden bei jedem Öffnen einer Liste geladen
CREATE INDEX IF NOT EXISTS idx_stores_user ON stores(user_id);
-- Tägliches Aufräumen: nur noch die abgelaufenen Zeilen lesen statt der ganzen Tabelle
CREATE INDEX IF NOT EXISTS idx_activity_time ON activity(created_at);
CREATE INDEX IF NOT EXISTS idx_idempotency_time ON idempotency_keys(created_at);
CREATE INDEX IF NOT EXISTS idx_cookbook_invites_book ON cookbook_invites(cookbook_id);
