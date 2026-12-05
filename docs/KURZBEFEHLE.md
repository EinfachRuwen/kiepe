# Kurzbefehle fürs iPhone, iPad und den Mac

Kiepe bringt fertige Kurzbefehle mit. Sie machen Kiepe auf Apple-Geräten fast zu einer App: mit Siri, im
Teilen-Menü, auf dem Home-Bildschirm, über die Action-Taste und in Automationen. In Kiepe unter
**`/kurzbefehle`** (Einstellungen → Integrationen → Siri & Kurzbefehle → „Fertige Kurzbefehle“) gibt es sie zum
Laden und dort verbindet man sie mit einem Tipp.

## Einrichten (für alle)

1. Auf dem iPhone in Safari Kiepe öffnen und anmelden, dann **`/kurzbefehle`** aufrufen.
2. **„Kiepe“ laden** tippen → die Kurzbefehle-App öffnet sich → „Kurzbefehl hinzufügen“. Nach Wunsch die
   kleinen Helfer dazu laden.
3. **Verbinden** tippen. Kiepe legt dabei ein Token „Kurzbefehle (iPhone)“ an und gibt es zusammen mit der
   Adresse an den Kurzbefehl weiter. Der speichert beides in `Kurzbefehle/kiepe-verbindung.txt` (iCloud Drive)
   und meldet „Kiepe ist eingerichtet ✓“. Alle Kiepe-Kurzbefehle auf dem Gerät nutzen diese eine Verbindung.

Klappt das Öffnen nicht (z. B. im Browser eines anderen Herstellers): **Code kopieren** tippen und danach
einen beliebigen Kiepe-Kurzbefehl starten. Er findet den Code in der Zwischenablage, speichert ihn und
ersetzt ihn dort durch „Kiepe ist verbunden ✓“. Wer einen Kurzbefehl ohne Verbindung startet, wird nach der Adresse gefragt und
landet auf derselben Seite.

Widerrufen: Einstellungen → API-Tokens → „Kurzbefehle (iPhone)“. Neu verbinden: in „Kiepe“ → ⚙️ Verbindung →
🔄 Neu verbinden.

## Die Kurzbefehle

| Kurzbefehl | Wofür | Typisch |
| --- | --- | --- |
| **Kiepe** | alles in einem: Menü und Teilen-Ziel | Home-Bildschirm, Teilen-Menü, „Hey Siri, Kiepe“ |
| **Auf die Einkaufsliste** | fragt „Was fehlt?“ und trägt ein, auch mehreres auf einmal | Siri, Action-Taste, Zurücktippen |
| **Rezept an Kiepe** | Rezept aus Link, Text, Foto, PDF oder Zwischenablage speichern | Teilen-Menü |
| **Bon an Kiepe** | Kassenbon als PDF oder Foto ablegen (ohne Eingabe: Kamera) | Teilen-Menü, Home-Bildschirm |
| **Was gibt es heute** | sagt, was heute auf dem Essensplan steht | Siri, HomePod, Automation um 17 Uhr |
| **Ich gehe einkaufen** | sagt den anderen Bescheid und zeigt, was noch fehlt | Automation „Ankommen am Supermarkt“ |

Das Menü von **Kiepe**:

- ➕ **Etwas auf die Liste** – Freitext wie „2 kg Äpfel, Milch und Brot“; Mengen, Einheiten und Listen
  („… auf die Drogerie-Liste“) erkennt Kiepe wie in der App.
- 🛒 **Einkaufsliste** – zeigt die offenen Artikel (bei mehreren Listen erst die Auswahl); was man antippt, wird
  abgehakt.
- 🍽️ **Heute** – was heute gekocht wird, mit Zeit und Portionen; „Rezept öffnen“ springt in Kiepe.
- 📅 **Essensplan** – die nächsten sieben Tage auf einen Blick.
- 📖 **Rezepte** – suchen, dann anzeigen, Zutaten auf die Liste, heute/morgen kochen, „heute gekocht“, teilen
  oder in Kiepe öffnen.
- 🔗 **Rezept aus der Zwischenablage**, 📷 **Kassenbon fotografieren**, 📣 **Einkauf melden** (ich gehe
  einkaufen, erledigt, fehlt noch was?, eigene Nachricht), ↗︎ **Kiepe öffnen**, ⚙️ **Verbindung**.

### Erkennung beim Teilen

Was an „Kiepe“ geteilt wird, ordnet Kiepe selbst ein (`shared/shortcut.ts` → `detectShare`):

- **Link** (Rezeptseiten in Safari, Instagram, TikTok, YouTube …) → Rezept-Import wie in der App.
- **Text** → sieht er nach Rezept aus (Zutaten mit Mengen und Zubereitung), wird er ein Rezept; sonst kommen die
  Zeilen als Artikel auf die Einkaufsliste.
- **PDF** → der Kurzbefehl liest den Text auf dem Gerät aus. Kassenbon (Summe, Händler, Preise) → Bon-Ablage,
  sonst Rezept.
- **Foto** → der Kurzbefehl fragt einmal: Kassenbon ablegen oder Rezept abtippen lassen. Fotos werden vorher
  auf höchstens 2000 Pixel verkleinert. Zum Abtippen (Rezept, Positionen auf dem Bon) braucht Kiepe Workers AI;
  ohne KI wird der Bon trotzdem abgelegt.

Nach einem gespeicherten Rezept bietet „Kiepe“ an: in Kiepe öffnen, Zutaten auf die Liste, heute kochen.

## Sicherheit und Datenschutz

- Die Dateien enthalten **weder Adresse noch Token**; sie sind für alle Kiepe-Instanzen gleich. Die Verbindung
  entsteht erst auf dem Gerät und liegt nur in `kiepe-verbindung.txt` in deinem iCloud Drive.
- Das Token darf lesen und schreiben, aber nichts in den Einstellungen ändern, keine Tokens anlegen und keine
  Push-Geräte umleiten (das geht nur mit Anmeldung in der App).
- Die Kurzbefehle sprechen nur mit deiner Kiepe-Adresse (`/api/shortcut/…`), mit niemandem sonst.

## Hilfe

- **„Laden“ tut nichts** – Safari fragt beim ersten Mal „Möchtest du … laden?“ → „Laden“. Öffnet sich die
  Kurzbefehle-App danach nicht, oben in Safari auf den Pfeil (Downloads) tippen und die Datei öffnen. In der
  installierten Kiepe-App (Home-Bildschirm) öffnet „Laden“ die Datei in Safari.
- **„Kiepe hat nicht wie erwartet geantwortet“** – Adresse falsch oder Token widerrufen: in „Kiepe“ → ⚙️ →
  Neu verbinden.
- **Kurzbefehl fehlt im Teilen-Menü** – im Teilen-Menü ganz nach rechts → „Mehr“ → „Bearbeiten“ → Kiepe
  hinzufügen. In der Kurzbefehle-App muss unter (i) „Im Share-Sheet anzeigen“ an sein.
- **Siri versteht den Namen nicht** – den Kurzbefehl in der Kurzbefehle-App umbenennen (z. B. „Einkaufsliste“);
  die Verbindung bleibt erhalten.
- **„Diesem Kurzbefehl wird nicht vertraut“** – kommt bei signierten Kurzbefehlen nicht vor. Wer eine eigene,
  unsignierte Fassung importiert, muss sie selbst signieren (siehe unten).

---

## Für Entwickler

### Aufbau

| Datei | Inhalt |
| --- | --- |
| `scripts/shortcuts/kit.mjs` | kleiner Baukasten für Kurzbefehl-Aktionen (Variablen, Wenn, Menüs, Webabfragen) und Property-List-Ausgabe |
| `scripts/shortcuts/definitions.mjs` | die sechs Kurzbefehle; `VERSION` muss zu `SHORTCUT_VERSION` in `shared/shortcut.ts` passen |
| `scripts/build-shortcuts.mjs` | baut `shortcuts/unsigned/*.shortcut` (lesbares XML) und `manifest.json` |
| `scripts/sign-shortcuts.mjs` | signiert nach `public/kurzbefehle/` (ausgeliefert unter `/kurzbefehle/<Name>.shortcut`) |
| `worker/routes/shortcut.ts` | Schnittstelle `/api/shortcut/*` |
| `shared/shortcut.ts` | Erkennung beim Teilen, Wochenübersicht, Einrichtungscode |
| `web/src/views/Kurzbefehle.tsx` | Seite `/kurzbefehle` (Laden, Verbinden, Tipps) |
| `tests/shortcuts.test.ts` | Aufbau der Kurzbefehle: Pflichtparameter jeder Aktion, Blöcke, Verweise, Routen, keine Tokens, Dateien aktuell und signiert |
| `tests/support/shortcut-sim.ts`, `tests/worker/shortcut-sim.test.ts` | Simulator: führt die Kurzbefehle gegen den echten Worker aus (Einrichten, Siri, Teilen, Liste, Rezepte …) |

### Ändern, bauen, signieren

```sh
# 1. scripts/shortcuts/definitions.mjs ändern
node scripts/build-shortcuts.mjs          # → shortcuts/unsigned/
npx vitest run tests/shortcuts.test.ts tests/worker/shortcut-sim.test.ts
node scripts/sign-shortcuts.mjs           # → public/kurzbefehle/ (Mac: `shortcuts sign`, sonst HubSign)
```

iOS importiert seit Version 15 nur signierte Kurzbefehle. `sign-shortcuts.mjs` nutzt auf dem Mac
`shortcuts sign --mode anyone` (macOS 12+, mit iCloud angemeldet), anderswo den Signierdienst
[HubSign](https://hubsign.routinehub.services) von RoutineHub (`--hubsign` bzw. `--mac` erzwingt eins von beiden).
Weil die Dateien nichts Persönliches enthalten, ist das unbedenklich. Die Tests schlagen fehl, wenn die
unsignierte Fassung neuer ist als die signierte (`source`-Prüfsumme in `public/kurzbefehle/manifest.json`).

Ändert sich die Schnittstelle so, dass alte Kurzbefehle nicht mehr passen, `SHORTCUT_VERSION` und `VERSION`
erhöhen. `/api/shortcut/hello` meldet die Version; die alten Routen sollten dann noch eine Weile weiter antworten.

### Schnittstelle `/api/shortcut/*`

Alle Aufrufe mit `Authorization: Bearer kp_…` (Token mit `read`, zum Ändern `write`). Jede Antwort hat
`message`: einen Satz für Mitteilung oder Siri. Auswahllisten kommen als einfache Textlisten (`labels`, `names`).
Fehler kommen wie überall als `{ "error", "message" }`.

| Aufruf | Zweck |
| --- | --- |
| `GET hello` | Verbindung prüfen: Name, Instanz, Version, darf schreiben, Listen |
| `GET lists` | Listen zur Auswahl (`multi`: `yes`/`no`, `names`, `defaultList`) |
| `POST add` `{ text, list? }` | Freitext auf die Liste (wie `/api/add`) |
| `GET list?list=` | offene Artikel (`labels`, `text`, `count`, `state`: `ok`/`empty`) |
| `POST check` `{ list?, items \| all }` | abhaken (Zeilen aus `labels`, als Text mit Zeilenumbrüchen oder Liste) |
| `POST notify` `{ type: going \| done \| add_request \| message, message?, list? }` | allen auf der Liste Bescheid sagen |
| `GET today?day=JJJJ-MM-TT` | was heute gekocht wird (`text`, `open`) |
| `GET week?from=JJJJ-MM-TT` | sieben Tage Essensplan als Text |
| `GET recipes?q=` | Rezepte suchen (`labels`) |
| `POST recipe` `{ recipe, action: show \| list \| today \| tomorrow \| cooked \| share \| open, day?, list?, servings? }` | etwas mit einem Rezept tun (`recipe`: Eintrag aus `labels` oder ID) |
| `POST share` `{ text?, url?, file? (Base64), pdfText?, as: auto \| recipe \| receipt \| items, list? }` | Geteiltes einordnen und speichern (`kind`: `recipe`, `receipt`, `items`) |

Beschrieben auch in `/api/openapi.json`.
