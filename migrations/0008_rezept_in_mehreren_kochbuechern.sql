-- Ein Rezept kann zusätzlich in weiteren Kochbüchern liegen (live geteilt, keine Kopie).
CREATE TABLE IF NOT EXISTS recipe_links (
  recipe_id TEXT NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
  cookbook_id TEXT NOT NULL REFERENCES cookbooks(id) ON DELETE CASCADE,
  added_by TEXT,
  added_at INTEGER NOT NULL,
  PRIMARY KEY (recipe_id, cookbook_id)
);
CREATE INDEX IF NOT EXISTS idx_recipe_links_book ON recipe_links(cookbook_id);
