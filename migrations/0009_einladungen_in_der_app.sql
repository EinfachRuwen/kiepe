-- Kiepe 0009: Einladungen zu Listen erscheinen auch in der App (annehmen oder ablehnen).
-- Keine Semikolons in Kommentaren verwenden: die Selbst-Migration trennt Anweisungen am Semikolon.

-- Bestehendes Konto, für das die Einladung gedacht ist (bei Einladung per Namenssuche oder bekannter E-Mail).
ALTER TABLE invites ADD COLUMN invitee_id TEXT;
-- Zeitpunkt, zu dem die eingeladene Person abgelehnt hat (NULL = offen oder angenommen).
ALTER TABLE invites ADD COLUMN declined_at INTEGER;
CREATE INDEX IF NOT EXISTS idx_invites_email ON invites(email);
CREATE INDEX IF NOT EXISTS idx_invites_invitee ON invites(invitee_id);
