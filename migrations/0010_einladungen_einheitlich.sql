-- Kiepe 0010: Ein Einladungssystem für alles. Neben Listen können Einladungen jetzt auch zu einem Kochbuch
-- oder einem Haushalt gehören (in der App annehmen oder ablehnen, dazu E-Mail und Push).
-- Keine Semikolons in Kommentaren verwenden: die Selbst-Migration trennt Anweisungen am Semikolon.
ALTER TABLE invites ADD COLUMN cookbook_id TEXT;
ALTER TABLE invites ADD COLUMN household_id TEXT;
CREATE INDEX IF NOT EXISTS idx_invites_cookbook ON invites(cookbook_id);
CREATE INDEX IF NOT EXISTS idx_invites_household ON invites(household_id);
