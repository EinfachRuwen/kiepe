# Kurzbefehle fürs iPhone, iPad und den Mac

Kiepe bringt fertige Kurzbefehle mit. Sie machen Kiepe auf Apple-Geräten fast zu einer App: mit Siri, im
Teilen-Menü, auf dem Home-Bildschirm, über die Action-Taste und in Automationen. In Kiepe unter
**`/kurzbefehle`** (Einstellungen → Integrationen → Siri & Kurzbefehle → „Fertige Kurzbefehle“) gibt es sie zum
Laden und dort verbindet man sie mit einem Tipp.

## Einrichten (für alle)

1. Auf dem iPhone in **Safari** Kiepe öffnen, anmelden und **`/kurzbefehle`** aufrufen.
2. **„Kiepe-Code kopieren“** tippen. Kiepe legt dabei ein Token „Kurzbefehle (iPhone)“ an und kopiert deinen
   persönlichen Kiepe-Code (Adresse und Token) in die Zwischenablage.
3. **„Kiepe“ laden** tippen → Safari fragt „Laden?“ → **Laden** → die Kurzbefehle-App öffnet sich →
   **„Kurzbefehl hinzufügen“**.
4. Die Kurzbefehle-App fragt jetzt nach dem **Kiepe-Code**: ins Feld tippen → **Einfügen** →
   **„Kurzbefehl hinzufügen“**. Fertig.

Die kleinen Helfer lädst du genauso, mit demselben Code (er bleibt in der Zwischenablage). Beim ersten Senden
fragt iOS einmal pro Kurzbefehl „Darf … an deine Kiepe-Adresse senden?“ → **Immer erlauben**.

Der Code steckt danach fest im jeweiligen Kurzbefehl (ganz oben, Text-Aktion „Kiepe-Code“). Es gibt keine
Datei und keine weitere Einrichtung. Wer das Feld leer lässt, bekommt beim Start den Hinweis „Kiepe verbinden“
und lädt den Kurzbefehl einfach noch einmal.

Widerrufen: Einstellungen → API-Tokens → „Kurzbefehle (iPhone)“. Neu verbinden: in „Kiepe“ → ⚙️ Verbindung →
🔄 Neu verbinden (öffnet `/kurzbefehle`), dann die Kurzbefehle neu laden.

## Die Kurzbefehle

| Kurzbefehl | Wofür | Typisch |
| --- | --- | --- |
| **Kiepe** | alles in einem: Menü und Teilen-Ziel | Home-Bildschirm, Teilen-Menü, „Hey Siri, Kiepe“ |
| **Auf die Einkaufsliste** | fragt „Was fehlt?“ und trägt ein, auch mehreres auf einmal | Siri, Action-Taste, Zurücktippen |
| **Rezept an Kiepe** | Rezept aus Link, Text, Foto, PDF oder Zwischenablage speichern | Teilen-Menü |
| **Bon an Kiepe** | Kassenbon als PDF oder Foto ablegen (ohne Eingabe: Kamera) | Teilen-Menü, Home-Bildschirm |
| **Was gibt es heute** | sagt, was heute auf dem Essensplan steht | Siri, HomePod, Automation um 17 Uhr |
| **Ich gehe einkaufen** | sagt den anderen Bescheid und zeigt, was noch fehlt | Automation „Ankommen am Supermarkt“ |

Das Menü von **Kiepe** besteht aus **Karten**: jede mit Symbol, Titel und einer Zeile mit dem aktuellen Stand.

- **Auf die Liste** – Freitext wie „2 kg Äpfel, Milch und Brot“; Mengen, Einheiten und Listen („… auf die
  Drogerie-Liste“) erkennt Kiepe wie in der App.
- **Einkaufsliste** – „7 offen · Einkauf“. Zeigt die offenen Artikel als Karten (Menge darunter, bei mehreren
  Listen erst die Auswahl); was man ankreuzt, wird abgehakt.
- **Heute** – „Linsensuppe · 30 Min“. Danach: Rezept öffnen, Zutaten auf die Liste, als gekocht vermerken. Ist
  nichts geplant: „Rezept aussuchen“.
- **Essensplan** – „3 von 7 Tagen geplant“, die nächsten sieben Tage auf einen Blick.
- **Rezepte** – suchen, als Karten wählen (Zeit, Portionen), dann anzeigen, Zutaten auf die Liste, heute/morgen
  kochen, „heute gekocht“, teilen oder in Kiepe öffnen.
- **Rezept aus der Zwischenablage**, **Kassenbon fotografieren**, **Einkauf melden** (ich gehe einkaufen,
  erledigt, fehlt noch was?, eigene Nachricht), **Kiepe öffnen**, **Verbindung**.
- **Neue Kurzbefehle** – erscheint oben, wenn es eine neuere Fassung gibt; ein Tipp öffnet `/kurzbefehle`.

Karten, Texte und Reihenfolge kommen von Kiepe selbst. Verbesserungen am Menü kommen deshalb meist ohne
Neuladen der Kurzbefehle an.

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

- Die Dateien enthalten **weder Adresse noch Token**; sie sind für alle Kiepe-Instanzen gleich. Den Kiepe-Code
  fügst du erst beim Hinzufügen auf deinem Gerät ein; er liegt dann nur in deinen Kurzbefehlen. Teile einen
  eingerichteten Kurzbefehl deshalb nicht weiter (oder widerrufe danach das Token).
- Das Token darf lesen und schreiben, aber nichts in den Einstellungen ändern, keine Tokens anlegen und keine
  Push-Geräte umleiten (das geht nur mit Anmeldung in der App).
- Die Kurzbefehle sprechen nur mit deiner Kiepe-Adresse (`/api/shortcut/…`), mit niemandem sonst.

## Hilfe

- **„Laden“ tut nichts** – Safari fragt beim ersten Mal „Möchtest du … laden?“ → „Laden“. Öffnet sich die
  Kurzbefehle-App danach nicht, oben in Safari auf den Pfeil (Downloads) tippen und die Datei öffnen. Die
  Seite in **Safari** öffnen, nicht in der installierten Kiepe-App (Home-Bildschirm) – dort zeigt Kiepe einen
  Hinweis mit Link.
- **„Kiepe verbinden“ beim Start** – beim Hinzufügen wurde kein Code eingefügt: auf `/kurzbefehle` den Code
  kopieren, den Kurzbefehl noch einmal laden und den Code einfügen (den alten Kurzbefehl kannst du löschen).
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
| `scripts/sign-shortcuts.mjs` | signiert nach `public/kurzbefehle/`; ausgeliefert als Download unter `/api/shortcut/file/<Name>` (Worker, immer `application/octet-stream`, nie HTML) |
| `worker/routes/shortcut.ts` | Schnittstelle `/api/shortcut/*` |
| `shared/shortcut.ts` | Erkennung beim Teilen, Wochenübersicht, Kiepe-Code, Dateinamen und Download-Adressen |
| `web/src/views/Kurzbefehle.tsx` | Seite `/kurzbefehle` (Kiepe-Code kopieren, Laden, Tipps) |
| `tests/shortcuts.test.ts` | Aufbau der Kurzbefehle: Pflichtparameter jeder Aktion, Blöcke, Verweise, Routen, keine Tokens, Dateien aktuell und signiert |
| `tests/support/shortcut-sim.ts`, `tests/worker/shortcut-sim.test.ts` | Simulator: führt die Kurzbefehle gegen den echten Worker aus (Einrichtungsfrage, Siri, Teilen, Liste, Rezepte …) |
| `scripts/shortcuts/macos/e2e.sh`, `.github/workflows/kurzbefehle-macos.yml` | echter Test auf einem Mac (siehe unten) |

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

### Einrichtungsfrage statt Datei

Jeder Kurzbefehl beginnt mit einer leeren Text-Aktion „Kiepe-Code“, an der eine Einrichtungsfrage hängt
(`WFWorkflowImportQuestions`, in `kit.mjs` → `question()`). Die Kurzbefehle-App fragt beim Hinzufügen danach und
schreibt die Antwort in die Aktion. Danach liest der Kurzbefehl `url` und `token` aus dem JSON. Es gibt bewusst
keine Datei mehr (`Datei abrufen`/`Datei sichern`): diese Aktionen scheitern ohne iCloud Drive oder fertig
gewählten Ordner mit „Wähle einen Wert für jeden Parameter“ bzw. „selected location doesn't exist“.

### Karten-Menüs (vCards)

Auswahllisten zeigen die Kurzbefehle als „Kontakte“: Kiepe liefert vCard-Text (`shared/shortcut.ts` → `vcards`,
`cardMenu`), der Kurzbefehl nennt ihn „Kiepe.vcf“ und lässt daraus wählen (`kit.mjs` → `chooseCards`). Jede Karte
hat Name (`N`/`FN`), Unterzeile (`ORG`) und Symbol (`PHOTO`, PNG aus `shared/shortcut-icons.ts`, erzeugt mit
`node scripts/shortcuts/icons.mjs` aus den Kiepe-Symbolen). Die Wahl kommt als Kontaktname zurück. Bei Menüs schlägt
der Kurzbefehl damit in `keys` den festen Schlüssel nach (`Wörterbuchwert abrufen`) und verzweigt danach. So
dürfen Namen übersetzt sein und sich ändern. Komma, Semikolon und Backslash werden nach RFC 2426 maskiert.

### Auf dem Mac prüfen

Der Workflow **„Kurzbefehle prüfen (macOS)“** läuft **nur von Hand**: GitHub → Actions → „Kurzbefehle prüfen
(macOS)“ → „Run workflow“. Mac-Minuten kosten etwa zehnmal so viel wie Linux-Minuten, deshalb startet ein Push ihn
nicht. Erst alles mit dem Simulator prüfen (`npx vitest run`), dann höchstens einmal auf dem Mac.
`scripts/shortcuts/macos/e2e.sh`:

1. baut Kiepe und startet es lokal (`wrangler dev`), legt einen Nutzer und ein Token an,
2. importiert die **signierten** Dateien aus `public/kurzbefehle/` in die echte Kurzbefehle-App, beantwortet die
   Einrichtungsfrage mit dem Kiepe-Code und prüft mit `shortcuts list`, dass alle sechs da sind,
3. führt sie aus (`shortcuts run`, Teilen über `shortcuts://run-shortcut`, Menüpunkte per Klick), bestätigt Apples
   Datenschutzabfrage und prüft auf dem Server, ob angekommen ist, was ankommen soll,
4. prüft zusätzlich, dass eine leer beantwortete Einrichtungsfrage ohne Fehler läuft.

Protokoll (`log.txt`, ✅/❌ je Prüfung), Fenstertexte und Bildschirmfotos jedes Schritts liegen im Artefakt
`kurzbefehle-macos` des Laufs. Ein Lauf dauert etwa 12 Minuten.

Neue Technik zuerst klein ausprobieren: Versuchs-Kurzbefehle in `scripts/shortcuts/macos/experiment.mjs` und
`experiment.sh` eintragen und die leere Datei `scripts/shortcuts/macos/nur-versuch` anlegen. Dann läuft auf dem
Mac beim nächsten Start von Hand nur der Versuch (rund 4 Minuten). Danach die Datei wieder löschen.

### Regeln aus den Mac-Läufen

Diese Fehler zeigen sich erst in der echten App („Wähle einen Wert für jeden Parameter in dieser Aktion“). Der
Simulator (`tests/support/shortcut-sim.ts`) und die Strukturtests bilden sie nach, damit sie gar nicht erst entstehen:

- **Kein Textvergleich auf einem Wörterbuchwert.** „Wenn … ist/ist nicht/enthält/beginnt mit“ auf
  `antwort.key('state')` oder auf der Ausgabe von „Wörterbuchwert abrufen“ bricht ab. `kit.if()` holt den Wert
  deshalb automatisch erst als Text (Text-Aktion bzw. Umwandlung in Text). „hat einen Wert“/„ist leer“ gehen direkt.
- **Keine Auswahl im „Sonst“-Zweig.** Erst den einfachen Fall erledigen und mit „Kurzbefehl beenden“ aufhören,
  dann auf oberster Ebene wählen (Muster in `cardMenu`, `shoppingList`, `recipeBrowser`).
- **Bash 3.2** auf dem Mac: Variablen vor Umlauten oder Anführungszeichen immer als `${name}` schreiben.

### Schnittstelle `/api/shortcut/*`

Alle Aufrufe mit `Authorization: Bearer kp_…` (Token mit `read`, zum Ändern `write`). Jede Antwort hat
`message`: einen Satz für Mitteilung oder Siri. Auswahllisten kommen als einfache Textlisten (`labels`, `names`).
Fehler kommen wie überall als `{ "error", "message" }`.

| Aufruf | Zweck |
| --- | --- |
| `GET hello` | Verbindung prüfen: Name, Instanz, Version, darf schreiben, Listen |
| `GET menu?name=main\|today\|recipe\|saved\|notify\|photo\|connection` | Karten-Menü: `title`, `cards` (vCards), `names`, `keys` (Name → fester Schlüssel); `v=` Version des Kurzbefehls, `day=`, `recipe=`, `q=` |
| `GET lists` | Listen zur Auswahl (`multi`: `yes`/`no`, `names`, `defaultList`, `cards`) |
| `POST add` `{ text, list? }` | Freitext auf die Liste (wie `/api/add`) |
| `GET list?list=` | offene Artikel (`labels`, `names`, `cards`, `title`, `text`, `count`, `state`: `ok`/`empty`) |
| `POST check` `{ list?, items \| all }` | abhaken (Zeilen aus `labels`, als Text mit Zeilenumbrüchen oder Liste) |
| `POST notify` `{ type: going \| done \| add_request \| message, message?, list? }` | allen auf der Liste Bescheid sagen |
| `GET today?day=JJJJ-MM-TT` | was heute gekocht wird (`text`, `open`) |
| `GET week?from=JJJJ-MM-TT` | sieben Tage Essensplan als Text |
| `GET recipes?q=` | Rezepte suchen (`labels`, `cards`) |
| `POST recipe` `{ recipe, action: show \| list \| today \| tomorrow \| cooked \| share \| open, day?, list?, servings? }` | etwas mit einem Rezept tun (`recipe`: Eintrag aus `labels` oder ID) |
| `POST share` `{ text?, url?, file? (Base64), pdfText?, as: auto \| recipe \| receipt \| items, list? }` | Geteiltes einordnen und speichern (`kind`: `recipe`, `receipt`, `items`) |

Beschrieben auch in `/api/openapi.json`.
