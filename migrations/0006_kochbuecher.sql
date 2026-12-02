-- Rezepte werden eigenständig: Kochbücher (allein oder gemeinsam), Ordner, Tag-Farben, Kochverlauf, öffentliche Links.

CREATE TABLE IF NOT EXISTS cookbooks (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  color TEXT NOT NULL DEFAULT 'weide',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS cookbook_members (
  cookbook_id TEXT NOT NULL REFERENCES cookbooks(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'editor',
  joined_at INTEGER NOT NULL,
  PRIMARY KEY (cookbook_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_cookbook_members_user ON cookbook_members(user_id);
CREATE TABLE IF NOT EXISTS cookbook_invites (
  id TEXT PRIMARY KEY,
  cookbook_id TEXT NOT NULL REFERENCES cookbooks(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  role TEXT NOT NULL DEFAULT 'editor',
  created_by TEXT,
  expires_at INTEGER,
  uses INTEGER NOT NULL DEFAULT 0,
  revoked INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

ALTER TABLE recipes ADD COLUMN cookbook_id TEXT;
ALTER TABLE recipes ADD COLUMN description TEXT NOT NULL DEFAULT '';
ALTER TABLE recipes ADD COLUMN yield_text TEXT NOT NULL DEFAULT '';
ALTER TABLE recipes ADD COLUMN prep_min INTEGER;
ALTER TABLE recipes ADD COLUMN cook_min INTEGER;
ALTER TABLE recipes ADD COLUMN total_min INTEGER;
ALTER TABLE recipes ADD COLUMN notes TEXT NOT NULL DEFAULT '';
ALTER TABLE recipes ADD COLUMN nutrition TEXT NOT NULL DEFAULT '{}';
ALTER TABLE recipes ADD COLUMN source_name TEXT NOT NULL DEFAULT '';
ALTER TABLE recipes ADD COLUMN author TEXT NOT NULL DEFAULT '';
ALTER TABLE recipes ADD COLUMN image_id TEXT;
ALTER TABLE recipes ADD COLUMN rating INTEGER NOT NULL DEFAULT 0;
ALTER TABLE recipes ADD COLUMN favorite INTEGER NOT NULL DEFAULT 0;
ALTER TABLE recipes ADD COLUMN source_uid TEXT;
ALTER TABLE recipes ADD COLUMN cooked_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE recipes ADD COLUMN last_cooked_at INTEGER;
CREATE INDEX IF NOT EXISTS idx_recipes_cookbook ON recipes(cookbook_id, updated_at);
CREATE INDEX IF NOT EXISTS idx_recipes_uid ON recipes(cookbook_id, source_uid);
CREATE INDEX IF NOT EXISTS idx_recipes_image ON recipes(image_id);

CREATE TABLE IF NOT EXISTS recipe_folders (
  id TEXT PRIMARY KEY,
  cookbook_id TEXT NOT NULL REFERENCES cookbooks(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  position INTEGER NOT NULL DEFAULT 0,
  rule TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_recipe_folders_book ON recipe_folders(cookbook_id);
CREATE TABLE IF NOT EXISTS recipe_folder_items (
  folder_id TEXT NOT NULL REFERENCES recipe_folders(id) ON DELETE CASCADE,
  recipe_id TEXT NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
  added_at INTEGER NOT NULL,
  PRIMARY KEY (folder_id, recipe_id)
);
CREATE INDEX IF NOT EXISTS idx_recipe_folder_items_recipe ON recipe_folder_items(recipe_id);
CREATE TABLE IF NOT EXISTS recipe_tag_colors (
  cookbook_id TEXT NOT NULL REFERENCES cookbooks(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  color TEXT NOT NULL,
  PRIMARY KEY (cookbook_id, name)
);
CREATE TABLE IF NOT EXISTS recipe_cooks (
  id TEXT PRIMARY KEY,
  recipe_id TEXT NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  servings INTEGER,
  note TEXT NOT NULL DEFAULT '',
  cooked_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_recipe_cooks_recipe ON recipe_cooks(recipe_id, cooked_at);
CREATE TABLE IF NOT EXISTS recipe_shares (
  token TEXT PRIMARY KEY,
  recipe_id TEXT NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
  created_by TEXT,
  views INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_recipe_shares_recipe ON recipe_shares(recipe_id);

ALTER TABLE meal_plan ADD COLUMN cookbook_id TEXT;
ALTER TABLE meal_plan ADD COLUMN note TEXT NOT NULL DEFAULT '';
