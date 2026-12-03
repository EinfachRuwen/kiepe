# Kiepe 2.0: Umsetzungsplan

Vorschau: `docs/konzept/vorschau.html`, klickbar: `docs/konzept/prototyp.html`. Ausführliche Erklärung jeder Ansicht: `docs/konzept/KONZEPT.md`. **Verbindlich für jede Oberfläche: `docs/konzept/DESIGN.md`** (Richtung, Verbote, Typografie, OKLCH-Farben, Raum, Bewegung, Bausteine, Prüfung). Prinzipien: pro Bildschirm eine Hauptaktion, Rückgängig statt Nachfragen, gute Voreinstellungen statt Einstellungen, Profi-Funktionen eine Ebene tiefer, Animationen 150 bis 250 ms (bei „Bewegung reduzieren“ aus).

Jede Etappe ist ein eigener PR. Vor jedem PR: `npm run check` und Screenshots (hell, dunkel, mobil).

## Etappe 1: Look und Gefühl
- **Gestaltungswerte aus `DESIGN.md` §3 bis §6** als CSS-Variablen in `web/src/styles.css`. Die alten Designs „Apple“, „Klar“ und „Markt“ bleiben nur, wenn sie sich daran anpassen lassen; sonst wird „Kiepe“ das einzige Design.
- **Zeilen statt farbiger Kacheln als Standard.** Die Regalansicht (freigestellte Fotos auf Papier) gibt es als Umschalter. Federstrich beim Abhaken nach §6.
- **Eingabeleiste unten angedockt** (Daumenzone).
- **Icon-Stil „Fotos“** als dritte Option (`iconStyle` in `web/src/store.ts`):
  - Katalogartikel über `shared/recipe/ingredient-image.ts` auf Zutatenfotos abbilden.
  - Für Katalog-IDs ohne Treffer das bisherige Icon behalten.
  - Optional: Zuordnung Katalog-ID → Foto vorberechnen in `scripts/build-ingredients.mjs`.
- **Designtokens überarbeiten:** wärmeres Papier, Tiefen und Schatten, besserer Dunkelmodus mit eigenen Flächenfarben. Neue Typografie-Skala, Vollkorn für Titel.
- **Korb-Fortschritt** oben in der Liste: Füllstand = abgehakte von allen Artikeln. Bei 100 % eine kurze Belohnung.
- **Abhak-Animation:** Kachel springt, fliegt per FLIP in den Korb. `navigator.vibrate(10)`, wo vorhanden.
- **View Transitions** (`document.startViewTransition`) für Liste ↔ Rezept und Rezeptkarte → Rezeptseite (Foto als gemeinsames Element).
- **Wischgesten auf Kacheln und Zeilen:** rechts = erledigt, links = Details. Fallback bleibt Tippen.

## Etappe 2: „Heute“ und ein Eingabefeld für alles
- **Neue Startseite `/`:** Gericht heute aus dem Essensplan (Kochen starten, „fehlt noch“ aus Vorrat und Liste), Einkaufsstatus, „Bald wieder nötig“, laufende Timer, zuletzt importiert. Listen ziehen nach `/lists` um.
- **Eingabefeld für alles** (`web/src/views/Omni.tsx`), Erkennung im Client:
  - URL → Rezeptimport
  - „?“ oder Frageform → Suche/„Was koche ich?“
  - sonst → Artikel mit dem vorhandenen Parser
- **Einkaufsmodus** (`/lists/:id/shop`): Vollbild, dunkel, große Zeilen nach Ladenreihenfolge, Wake Lock, Abschluss mit Summe (Preise aus den Artikeln).

## Etappe 3: Neue Funktionen
- **Kassenbon scannen:** Workers AI Vision → Positionen. Abgleich mit offenen Artikeln, abhaken, Preise lernen (Tabelle `prices`). Verbrauch über `worker/aiusage.ts`, Sparmodus beachten (`worker/d1guard.ts`).
- **„Was kann ich kochen?“:** Rezepte nach Abdeckung durch Vorrat und Liste sortieren, Anzeige „fehlt: …“.
- **Wochenplan per KI:** Vorschläge aus der eigenen Sammlung (Vorlieben, lange nicht gekocht, Saison, Reste), eine Bestätigung, Zutaten auf die Liste.
- **Saisonkalender** (`data/seasons.txt`) und Reste-Ideen.

## Etappe 4: Einstieg, Sicherheit, Pflege
- **Einstieg in 3 Schritten**, illustrierte leere Zustände.
- **Tägliche Sicherung** (Cron) als JSON nach R2, falls das Binding `PHOTOS` existiert. Wiederherstellen in Verwaltung → Datenbank. Umgesetzt: `worker/backup.ts`, Admin-API `/api/admin/backups`, Details in DEPLOY.md und `docs/D1-LAST.md`.
- **Fehlerübersicht für Admins:** Tabelle `errors` (gedrosselt, Sparmodus beachten), Ansicht in der Verwaltung. Umgesetzt: `worker/errors.ts`, Migration 0014, `GET /api/admin/errors?days=7`, Tab „Fehler“.

## Offene Kleinigkeiten
- ~~Gast-Ansicht pollt ohne ETag~~ erledigt: `GET /api/guest` mit ETag/304, `Guest.tsx` schickt If-None-Match.
- ~~Kaufhistorie nie bereinigt~~ erledigt: Cron löscht Käufe älter als 3 Jahre in Batches (`worker/maintenance.ts`, Index `idx_purchases_time`).
- Import: Datum des Social-Beitrags als optionales Feld `postedAt` (ISO 8601) in `ImportedRecipe` und in der Antwort von `POST /api/recipes/import`, sofern die Plattformseite es liefert (Instagram `taken_at_timestamp`, TikTok `createTime`, YouTube `publishDate`/`uploadDate`/`datePublished`, og `article:published_time`). Die Anzeige in der Import-Ansicht fehlt noch (Etappe 4, Oberfläche).

## Nachzuziehen (aus PR „Druck, PDF, öffentlicher Link“)
- PDF und öffentliche Seite an `DESIGN.md` angleichen:
  - Großbuchstaben-Labels mit Sperrung (Eyebrow, Kennzahl-Labels) in Satzschreibung umstellen;
  - grüne Unterstriche unter Überschriften entfernen;
  - den Kennzahlenblock als ruhige Metazeile setzen;
  - Hero ohne Verlauf mit dem Titel unter dem Foto.
- Timer-Hinweise im Dunkelmodus der öffentlichen Seite mit zu wenig Kontrast.

## Ladenvorlagen (Grundstock seit heute, Ausbau in Etappe 2)
- **Heute schon:** Beim Anlegen erkennt Kiepe die Kette am Namen (Aldi, Lidl, Rewe, Edeka, Kaufland, dm, Bio, Getränke, Baumarkt …) und übernimmt die typische Reihenfolge. Danach lernt Kiepe beim Abhaken dazu. In jedem Geschäft lässt sich eine Vorlage nachträglich wählen.
- **Ausbau, drei kurze Fragen beim ersten Einkauf** im Einkaufsmodus:
  - „Wo ist der Bäcker? Am Eingang / bei den Kassen / gibt es keinen“
  - „Kommen Getränke zuerst oder zuletzt?“
  - „Liegt die Tiefkühlung in der Mitte oder am Ende?“

  Jede Antwort verschiebt einen ganzen Block. Eine Frage pro Bildschirm, überspringbar.
- **Neuer Einkaufsmodus:** Die Gangnummern ergeben sich aus der Reihenfolge. Ein langer Druck auf einen Gang verschiebt ihn, die Änderung gilt nur für diesen Laden.
