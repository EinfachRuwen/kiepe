# D1-Last: warum das Tageslimit erreicht wurde und was geändert wurde

D1 (Free) erlaubt 5 Mio. gelesene und 100.000 geschriebene Zeilen pro Tag, **kontoweit**. Gezählt wird jede Zeile, die D1 anfasst, auch bei einer Tabellendurchsuchung ohne Index, nicht die Byte-Größe. Die ~100 MB Fotos in `photos` belasten das Zeilenlimit kaum (ein Foto = eine Zeile), aber die Speichergrenze und die Übertragung (siehe Empfehlung R2).

Messung der betroffenen Instanz: 118.000 Abfragen und 5,05 Mio. gelesene Zeilen an einem Tag, Spitzen von 8.000 bis 12.000 Abfragen je 15 Minuten, im Schnitt ~43 Zeilen pro Abfrage. Es sind also sehr viele Abfragen, die einzeln mittelschwer sind.

## Die größten Verbraucher (vorher)

| # | Verursacher | Warum teuer | Grobe Kosten |
|---|---|---|---|
| 1 | Schema-Prüfung `ensureSchema` bei jedem Isolate-Start | ~25 Einzelabfragen auf `sqlite_master` (über 100 Einträge), jede liest alle Einträge | ~2.500 Zeilen je Start, bei vielen Isolate-Starts pro Tag mehrere 100.000 |
| 2 | `/api/repurchase` (Nachkauf-Chips) bei jedem Öffnen einer Liste **und bei jeder Änderung der Zahl offener Artikel** | liest die gesamte Kaufhistorie (wächst unbegrenzt, `purchases` wird nie bereinigt) plus offene Artikel | je Aufruf = Anzahl aller Käufe, bei 5.000 Käufen 5.000 Zeilen, mehrfach pro Einkauf |
| 3 | `/api/learned` beim App-Start (und nach Login) | Käufe gruppiert, alle eigenen Artikel aller Listen, Käufe nochmals, bis 2.000 Begriffe | ~2x alle Käufe + alle Artikel je Start |
| 4 | Polling-Rückfall ohne WebSocket (alle 20 s) | lädt jedes Mal die ganze Liste (alle Artikel, Mitglieder, Geschäft) | ~100 Zeilen x 3 pro Minute, bei geöffnetem Tab ~ 18.000 Zeilen pro Stunde und Person |
| 5 | `GET /api/recipes` (ganze Bibliothek) bei jedem Einblenden der Rezeptansicht | Rezepte (3x durch OR, Zähler, Ordner, Ordner-Zuordnungen, Tag-Farben) | ~3 x Anzahl Rezepte je Aufruf |
| 6 | Rezept-Import mit Dubletten-Prüfung nach Quell-Adresse | `cookbook_id + source_url + title` ohne passenden Index: liest das ganze Kochbuch je Rezept | bei Massenimport N² Zeilen |
| 7 | Tägliches Aufräumen (`activity`, `idempotency_keys`, `photos` mit `NOT IN`-Unterabfragen über `list_items`, `recipe_photos`) | volle Tabellendurchsuchungen | je Lauf Zehntausende Zeilen |
| 8 | Rezept löschen / Rezept im Essensplan (`meal_plan.recipe_id`), Geschäfte laden (`stores.user_id`, bei jedem Öffnen einer Liste), Konto-/Kochbuch-Löschung | kein Index, Durchsuchung der ganzen Tabelle | klein, aber häufig (Geschäfte) |
| 9 | `getSettings` (~30 Zeilen) bei Katalog, Gast-Link, `/api/instance`, E-Mail; `getSetting('catalog_version')` bei jeder Listenaktion | immer neu aus D1 | 1 bis 30 Zeilen je Anfrage |
| 10 | `rateLimit`: SELECT + UPDATE/INSERT, Token-Aufrufe schreiben `last_used_at` bei jeder Anfrage | 2 Anweisungen bzw. 1 Schreibvorgang je Anfrage | klein, aber Schreibvorgänge zählen extra |

## Was geändert wurde

Indizes (Migration `migrations/0012_indizes.sql`, wird beim Start automatisch nachgezogen):
`list_items(list_id, updated_at)`, `list_items(photo_id)` (teilweise), `recipe_photos(photo_id)`, `photos(r2, created_at)`, `photos(user_id)`, `recipes(cookbook_id, source_url)`, `meal_plan(recipe_id)`, `meal_plan(day)`, `meal_plan(cookbook_id)`, `stores(user_id)`, `activity(created_at)`, `idempotency_keys(created_at)`, `cookbook_invites(cookbook_id)`. Die Tests prüfen mit `EXPLAIN QUERY PLAN`, dass sie benutzt werden. Neue Indizes kosten je Schreibvorgang eine Zeile mehr, nur bei `list_items` (Artikel anlegen/ändern) und `activity` fällt das ins Gewicht, spart dort aber ein Vielfaches beim Lesen.

Pro Anfrage / Isolate-Start:
- `worker/schema.ts`: Schnellweg. Ist die neueste Migration in `d1_migrations` verbucht, kostet der Start **1 Zeile** statt ~2.500. Der langsame Weg liest `sqlite_master` einmal und bucht danach immer in `d1_migrations`. Parallele Starts teilen sich einen Lauf.
- `worker/db.ts`: Einstellungen 60 s im Isolate zwischengespeichert (`setSetting` und Katalog-Änderung invalidieren sofort im selben Isolate, in anderen nach höchstens 60 s). `rateLimit` ist eine einzige Anweisung. Zähler für ETags (`rev_…`) erscheinen nicht in den Einstellungen.
- `worker/auth.ts`: `last_used_at` von API-Tokens höchstens alle 5 Minuten schreiben.

Antworten, die sich selten ändern:
- **Listen (`GET /api/lists/:id`)** liefern einen `ETag` aus wenigen Zeilen (Stand der Liste, jüngster Artikel über den neuen Index, Mitgliederzahl, Geschäft). Der Client (`web/src/store.ts`, `getIfChanged` in `web/src/api.ts`) fragt beim Hintergrund-Abgleich mit `If-None-Match` und bekommt bei Unverändertem `304` (ca. 5 bis 10 Zeilen statt ~100). Nach 6 ruhigen Abfragen wird nur noch minütlich gefragt, im Sparmodus alle 120 s, spätestens alle 5 Minuten wird einmal komplett geladen. Normale Aktualisierungen (WebSocket-Signal, nach eigenen Änderungen) laden unverändert voll.
- **Bibliothek (`GET /api/recipes`)**: `ETag` aus einem Zähler (`rev_library` in `settings`), der nach jeder schreibenden Anfrage außerhalb von Listen/Gästen/Anmeldung hochgezählt wird (Middleware in `worker/index.ts`, auch für MCP). Antwort mit `Cache-Control: private, no-cache`: der Browser fragt bei jedem Aufruf nach und bekommt `304` ohne eine einzige gelesene Rezeptzeile. Ändert irgendjemand auf der Instanz ein Rezept, laden alle einmal neu.
- **`/api/learned`**: `ETag` aus letztem Kauf, letzter Listenänderung und einem Lern-Zähler je Person; Nutzungszähler und eigene Artikel nur noch aus dem letzten Jahr.
- **Nachkauf-Vorschläge** (`worker/insights.ts`): die Analyse der Kaufhistorie wird 10 Minuten im Isolate gehalten (nur die letzten 730 Tage). Offene und seit der Berechnung angefasste Artikel werden bei jedem Aufruf frisch ausgefiltert (billig über `idx_items_list_upd`). `/api/stats` und die MCP-Statistik ebenso 10 Minuten.

## Schutzschaltung gegen das Tageslimit (`worker/d1guard.ts`)

- `env.DB` wird in `fetch` und `scheduled` einmal umhüllt und zählt `rows_read`/`rows_written` aus `meta` pro Isolate (`first()` läuft dafür intern über `all()`, weil D1 dort keine Meta-Daten liefert).
- Gebucht wird gebündelt (alle ~30 s oder ab 50.000 Zeilen, per `waitUntil`) in zwei Zeilen `rev_d1r:<UTC-Tag>` / `rev_d1w:<UTC-Tag>` der Tabelle `settings`; der gemeinsame Tagesstand wird höchstens alle 60 s aufgefrischt. Pro Anfrage wird nur im Speicher gerechnet. Alte Tageszeilen räumt der Cron weg.
- Budget (Admin-Einstellungen `d1_daily_read_budget`, `d1_daily_write_budget`, 0 = aus): Standard **4.000.000 gelesene, 80.000 geschriebene Zeilen** je UTC-Tag. Die höhere der beiden Auslastungen zählt.
- **Ab 70 % Sparmodus** (Header `x-kiepe-saver: 1`): der Client pollt nur noch alle 120 s. Teure Endpunkte antworten `503` (`saver_mode`) mit verständlicher Meldung: Sammelimport (`/api/recipes/bulk`, `/api/me/import`), Export, `/api/stats`, `/api/repurchase`, Rezept-Feeds, Admin-Statistik/Audit.
- **Ab 95 % kritisch** (`x-kiepe-saver: 2`): erlaubt sind nur Anmeldung/Grunddaten (`/api/me`, `/api/instance`, `/api/auth/*`), Lesen der Listen, Rezepte, des Katalogs und der Icons/Fotos, Änderungen an Listen (inkl. Quick-Add, Gast-Links) sowie Admin-Einstellungen und `/api/admin/d1`. Alles andere (auch `/mcp`) antwortet `503` „Tageslimit fast erreicht, ab 1 Uhr wieder alles“. Der Tagesüberblick per E-Mail entfällt.
- `GET /api/admin/d1` liefert Stand, Budget, Prozent, Modus und Zeitpunkt des Zurücksetzens. Die UI dazu fehlt noch.
- Hinweis: Das Zählen sieht nur diesen Worker. Andere Datenbanken im selben Konto zählen für das Kontolimit mit, daher ist das Standardbudget bewusst unter 5 Mio.

## Grobe Schätzung vorher / nachher (eine Person, typischer Tag)

Annahmen: 3.000 Käufe, 150 Rezepte, 3 Listen mit je ~60 Artikeln, 20 Isolate-Starts, 15 App-Starts, 40 Listenöffnungen, 30 Abhak-Aktionen, 2 Stunden Tab im Vordergrund ohne WebSocket, 10 Rezeptansichten.

| Posten | vorher | nachher |
|---|---|---|
| Schema-Prüfung | 20 x 2.500 = 50.000 | 20 x 1 = 20 |
| Nachkauf-Chips | (40 + 30) x ~3.100 = ~217.000 | 1 bis 6 Berechnungen x 3.000 + 70 x ~60 = ~25.000 |
| `/api/learned` | 15 x ~9.500 = ~140.000 | ~1 bis 3 Berechnungen x ~5.000 + 15 x 5 = ~15.000 |
| Polling | 360 x 130 = ~47.000 | 360 x ~8 = ~3.000 (weniger bei Ruhe) |
| Bibliothek | 10 x ~500 = 5.000 | ~1 Mal + 9 x 2 = ~600 |
| Einstellungen, Rate-Limit, Sonstiges | ~15.000 | ~2.000 |
| **Summe je Person** | **~470.000** | **~46.000** |

Mit zehn Personen ergibt das vorher ~4,7 Mio. (genau die gemessenen 5,05 Mio.) und nachher grob 0,5 Mio. pro Tag. Die Zahlen sind Schätzungen, die echte Entwicklung zeigt `GET /api/admin/d1` bzw. das D1-Dashboard.

## Empfehlung: Fotos nach R2

Fotos liegen ohne R2-Bucket als Base64 in `photos.data` (D1-Speicher, Free: 5 GB je Konto, 500 MB je Datenbank). Mit R2 liegen sie außerhalb von D1; die Tabelle behält nur die Zeile. Das senkt Datenbankgröße, Sicherungen und Lesevolumen.

1. Bucket anlegen: `wrangler r2 bucket create kiepe-photos`.
2. In `wrangler.jsonc` das Binding `PHOTOS` ergänzen (siehe Kommentar dort) und neu deployen. Neue Fotos gehen ab dann nach R2 (`worker/photos.ts`).
3. Vorhandene Fotos verschieben: als Admin (Sitzung, nicht per Token) wiederholt
   `POST /api/admin/photos/migrate-r2?limit=25`
   aufrufen, bis `"done": true` kommt. Der Aufruf ist idempotent: Er schreibt erst nach R2, stellt dann die Zeile um (`data = NULL`, `r2 = 1`) und lässt bei Fehlern das Foto in D1 lesbar (`failed` zählt sie). Ohne Binding antwortet er mit 409. Eine Oberfläche dafür gibt es nicht, der Endpunkt ist gedacht für `curl` mit Sitzungs-Cookie und CSRF-Header.
4. Danach belegt D1 den Platz u. U. weiterhin (SQLite gibt Speicher nicht automatisch zurück). Notfalls Datenbank exportieren und neu importieren.

## Tägliche Sicherung nach R2, Fehlerübersicht, Kaufhistorie (Etappe 4)

**Sicherung** (`worker/backup.ts`, nur mit Binding `PHOTOS`): Der tägliche Cron liest jede Zeile der gesicherten Tabellen **einmal** (Schreibzeilen: 0, die Datei geht nach R2). Abfragen laufen als Batch über alle Tabellen, je Seite von 2.000 Zeilen und Tabelle; das Schema kostet ~150 gelesene Zeilen (`sqlite_master`, Spalten, Fremdschlüssel). Abschätzung: gelesene Zeilen ≈ Summe aller Tabellenzeilen ohne `sessions`, `rate_limits`, `idempotency_keys`, `ai_usage`, `errors` und Foto-Inhalte.

| Instanz | Zeilen gesamt (ca.) | Sicherung (gelesen) | Anteil am Tageslimit (5 Mio.) |
|---|---|---|---|
| klein (1 bis 3 Personen, 1.000 Käufe, 100 Rezepte) | 3.000 bis 6.000 | ~3.000 bis 6.000 | 0,1 % |
| mittel (10 Personen, 15.000 Käufe, 400 Rezepte) | 25.000 bis 40.000 | ~25.000 bis 40.000 | 0,5 bis 0,8 % |
| groß (50.000 Käufe, 2.000 Rezepte) | ~100.000 | ~100.000 | 2 % |

Die Sicherung wird bei kritischem Stand der Schutzschaltung (ab 95 %) übersprungen, im Sparmodus läuft sie (sie ist einmalig und klein gegen die Tageslast). Subrequests: ein Batch je Runde, also etwa `1 + 2 + ceil(größte Tabelle / 2.000)` Abfragen. Das Free-Limit von 50 Subrequests je Aufruf reicht damit für Tabellen bis ~90.000 Zeilen. Der Speicher hält den Inhalt der Datenbank ohne Fotos (gezippt wird im Speicher); bei mehreren hundert MB Nutzdaten wäre ein anderer Weg (Multipart-Upload) nötig.

**Wiederherstellen** liest einmal alle gesicherten Tabellen (Vergleich mit dem Stand jetzt, zugleich der Rückgängig-Punkt), die Vorschau liest dasselbe ohne zu schreiben. Geschrieben werden nur Zeilen, die sich unterscheiden (neu, geändert, entfernt); jede Zeile zählt mit ihren Indizes mehrfach. Vorschau und Wiederherstellen sind im Sparmodus gesperrt.

**Fehlerübersicht** (`worker/errors.ts`, Tabelle `errors`, Migration 0014): höchstens ~200 Schreibvorgänge je Tag und Isolate (je Schreibvorgang ein UPDATE, bei Misserfolg ein INSERT). Gleiche Fehler (`kind + code + path`) zählen innerhalb von 10 Minuten `count` hoch; im selben Isolate wird dieselbe Meldung binnen 60 Sekunden gar nicht geschrieben, sondern im Speicher gezählt. Aufbewahrung 30 Tage (Cron, Index `idx_errors_at`). Das Lesen (`GET /api/admin/errors`) liest höchstens 300 Zeilen.

**Kaufhistorie:** Käufe älter als 3 Jahre löscht der Cron in Batches zu 500 (`DELETE … WHERE id IN (SELECT id … WHERE purchased_at < ? LIMIT 500)`, Index `idx_purchases_time` aus Migration 0014), höchstens 3.000 je Lauf, damit große Altbestände über mehrere Nächte schrumpfen. Die Löschung entfällt im kritischen Stand.

**Gast-Ansicht:** `GET /api/guest` liefert einen `ETag` (Link, Liste, jüngster Artikel, Geschäft, Instanzeinstellungen) und antwortet bei `If-None-Match` mit 304. Ein unveränderter Abgleich kostet nur Link, Liste, `MAX(updated_at)` und Geschäft (wenige Zeilen) statt aller Artikel. `Guest.tsx` schickt den ETag im Polling-Rückfall und setzt ihn nach eigenen Änderungen zurück.

## Offene Punkte

- UI für `GET /api/admin/d1` und für die Budget-Felder.
- Die Zähler im Isolate sind nur so genau wie die Verteilung auf mehrere Isolates (Auffrischung alle 60 s); bei Lastspitzen kann das Budget um ein paar Prozent überschritten werden. Daher das Standardbudget unter dem echten Limit.
- Durable Object `ListHub` nutzt keine Datenbank und ist deshalb nicht umhüllt.
