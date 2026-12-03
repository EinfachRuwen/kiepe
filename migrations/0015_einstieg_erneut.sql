-- Admins können einem Nutzer den Einstieg in drei Schritten noch einmal zeigen lassen.
-- 1 = beim nächsten Öffnen erscheint der Einstieg; nach Abschluss setzt der Nutzer es selbst zurück.
ALTER TABLE users ADD COLUMN show_intro INTEGER NOT NULL DEFAULT 0;
