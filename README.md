<p align="center">
  <img src="public/logo.svg" alt="Kiepe: der Korb" width="120">
</p>

# Kiepe

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/EinfachRuwen/kiepe)

**Kiepe ist eine gemeinsame Einkaufsliste mit Kochbuch und Wochenplan.** Du planst das Essen und Kiepe zählt gleiche Zutaten zusammen. Was schon im Vorrat steht, lässt du beim Übertragen auf die Liste einfach weg.

Braucht ihr für zwei Rezepte 400 g und 800 g Kartoffeln, steht auf dem Einkaufszettel **1,2 kg Kartoffeln**. Wer gerade im Laden ist, kann die Liste per QR-Code öffnen und Artikel ohne Konto abhaken. Die anderen sehen die Änderungen sofort.

[Selbst hosten](DEPLOY.md) · [Apps für iPhone, iPad und Android](docs/APP.md) · [Home Assistant](#home-assistant) · [English](#english)

Eine *Kiepe* ist ein geflochtener Korb, den man auf dem Rücken trägt.

| Liste (hell) | Liste (dunkel) | Vorschläge beim Tippen |
|---|---|---|
| ![Liste mobil, hell](docs/screenshots/mobil-liste.png) | ![Liste mobil, dunkel](docs/screenshots/mobil-liste-dunkel.png) | ![Mengen-Vorschläge](docs/screenshots/mobil-vorschlaege.png) |

| Teilen per QR-Code | Einstellungen | Desktop |
|---|---|---|
| ![Für Einkauf teilen](docs/screenshots/mobil-teilen.png) | ![Einstellungen](docs/screenshots/mobil-einstellungen.png) | ![Desktop](docs/screenshots/desktop-liste.png) |

## Das kann Kiepe

### Einkaufen und Teilen
- **Gemeinsame Listen** mit Rollen (Besitz, Bearbeiten, Nur lesen), Einladung per Link oder E-Mail, **Echtzeit-Sync** über WebSockets (Durable Objects) mit Polling-Rückfall
- **Für Einkauf teilen**: kurzer Gast-Link (24 Stunden) mit QR-Code, ein Tipp genügt. Der Gast hakt ab oder hakt ab und fügt hinzu, ganz ohne Konto. Widerruf jederzeit in den Listeneinstellungen
- **Gast-Links** mit längerer Laufzeit (7 Tage, 30 Tage, unbegrenzt) und Rechten nach Wahl (nur ansehen / abhaken / abhaken & hinzufügen)
- **Als Text teilen** mit einem Tipp: saubere Liste mit Mengen, nach Bereichen gruppiert
- **Benachrichtigungen**: „Ich gehe einkaufen“, „Einkauf erledigt“, „Fehlt noch was?“, eigene Nachricht, per Web Push und im Verlauf, optional täglicher E-Mail-Überblick

### Artikel und Mengen
- **Mengen-Vorschläge** beim Hinzufügen: passende Chips wie „1 l“, „6 x 1 l“, „fettarm“ für jeden der 1578 Katalog-Artikel und für eigene Artikel, dazu Notiz/Freitext
- **Das Regal**: freigestellte Zutatenfotos ohne Kacheln auf dem Papier, Bereiche als Haarlinien-Überschriften, abgehakte Artikel unter „Im Korb“ (eingeklappt). Abhaken zeichnet einen **Federstrich** durch den Namen; nach 600 ms gleitet der Artikel in den Korb, ein zweiter Tipp davor nimmt es zurück. Umschalter **Raster/Zeilen** (pro Gerät gemerkt), Menge ändern und Details über langes Drücken (am Desktop „…“), Eingabe „Was fehlt?“ unten in der Daumenzone (Desktop: oben), Icon-Stil „Fotos“, **mehrstufiges Rückgängig** (bis zu 20 Schritte, Strg/⌘+Z). Teilen und Mehr (Verlauf, Einstellungen, Ansicht) liegen in Blättern; Gestaltung: `docs/konzept/DESIGN.md`
- **1578 Artikel** in 26 Bereichen mit fast 2000 Synonymen und Dialektformen (Semmel/Schrippe/Weckle, Paradeiser, Erdäpfel, Rüebli …)
- **Schlaue Erkennung**: „2 kg Äpfel, 3x Milch fettarm und zwei Packungen Nudeln“ wird zu drei Artikeln mit Mengen. Tippfehler (Damerau-Levenshtein + Trigramme), Singular/Plural, Komposita, lernt aus Korrekturen pro Konto
- **Eigene Artikel** bleiben gespeichert und werden wiedergefunden
- Artikel-Details: Menge/Angabe, Foto, Preis, Fälligkeit, Wiederholung (z. B. alle 14 Tage), eigenes Icon, eigener Bereich

### Bald wieder nötig (Nachkauf)
- Kiepe lernt aus dem eigenen **Einkaufsverlauf**, welche Artikel in welchem Rhythmus gebraucht werden (wöchentlich, im Wechsel, regelmäßig, unregelmäßig)
- Nach einer Lernphase (mindestens 3 Wochen und 3 Käufe pro Artikel) erscheint die Zeile **„Bald wieder nötig“** direkt über der Liste. Ein Tipp legt den Artikel zurück auf die Liste
- Was nicht mehr gekauft wird, verschwindet von selbst wieder aus den Vorschlägen

### Eigene Icons
- **Bild hochladen** in den Einstellungen (Läden & Listen): Kiepe verkleinert es im Browser auf 256 Pixel und ordnet es einem Artikel zu
- **KI-Assistenten können Icons erstellen**: über MCP nimmt Kiepe fertige PNG/WebP/SVG-Dateien entgegen, mit Stilvorlage (`get_icon_style`), Prüfung und Größenlimits
- Strikte Prüfung: SVG wird bereinigt (keine Skripte, keine fremden Verweise), Rasterbilder werden an ihren echten Bytes erkannt

### Organisation
- **Bereichs-Reihenfolge** pro Liste oder pro Geschäft (Gang-Reihenfolge deines Ladens). Kiepe lernt sie pro Geschäft aus der Reihenfolge, in der ihr abhakt (abschaltbar)
- **Drag & Drop** bei eigener Reihenfolge, für alle live synchronisiert
- **Rezepte und Kochen**: eine eigene Rezeptsammlung mit Kochmodus, siehe [unten](#rezepte-und-kochen). **Essensplan** für die Woche, auch gemeinsam
- **Vorrat** (voll/genug/wenig/leer, Leeres mit einem Tipp auf die Liste) und **Vorlagen** (z. B. Wocheneinkauf)
- **Kundenkarten** (EAN-13, Code 128, QR) mit Kamera-Scan, **Strichcode-Scan** für Artikel (Open Food Facts)
- Spracheingabe, Liste einfügen, Budget & Preise, Statistik und Einkaufsverlauf

### Rezepte und Kochen
- **Rezepte aus Social Media**: Link von **Instagram** (Posts, Reels, Karussells), **TikTok**, **YouTube/Shorts**, **Pinterest**, Facebook, Threads oder X einfügen oder teilen. Kiepe liest die Beschreibung (Caption) samt Titelbild, folgt einem Rezeptlink darin (Blog, Pinterest-Quelle) und lässt die Caption von Workers AI zu einem sauberen Rezept ordnen; bei wenig Text liest die KI auch Texteinblendungen im Titelbild. Ohne KI oder bei ausgeschöpftem Tageskontingent übernimmt ein eigener Caption-Leser (Emoji-Listen, 1️⃣-Schritte, Hashtags weg). Originaltext, Account und Link bleiben im Rezept erhalten
- **Import von überall**: Link einfügen (schema.org/JSON-LD, Microdata oder Seitentext, samt Titelfoto; Seiten ohne Rezeptdaten ordnet auf Wunsch Workers AI, geprüft gegen den Seitentext), Text einfügen (Mail, Chat, PDF), Dateien ziehen: ZIP-Exporte anderer Rezept-Apps (`.crumb`, `.paprikarecipes`, `.melarecipes`), JSON/schema.org, Markdown, Text und gespeicherte Webseiten. **Osta-PDFs** (in Osta ein Rezept als PDF teilen) liest Kiepe ohne KI direkt im Browser: Zutaten, Schritte, Portionen, Zeiten, Nährwerte und Titelfoto, auch viele PDFs auf einmal (pdf.js wird nur dafür nachgeladen). Ganze Sammlungen mit Hunderten Rezepten und Fotos in unter einer Minute, Doppelte werden erkannt, leere Einträge auf Wunsch neu von der Webseite geholt
- **Schneller importieren**: Teilen-Menü der installierten App (Android), Lesezeichen-Knopf für den Desktop, Link auf die Bibliothek ziehen oder einfügen, [fertige Kurzbefehle fürs iPhone](docs/KURZBEFEHLE.md) (Teilen → „Kiepe“), KI-Assistenten per MCP
- **Kochbücher**: eigene und gemeinsame Sammlungen mit Rollen (Besitz, Bearbeiten, Nur lesen) und Einladungslink mit QR-Code. Gemeinsame Kochbücher teilen auch den Essensplan
- **Ordnen**: Ordner, intelligente Ordner mit Regeln (Tags, Zeit, Bewertung, Favoriten, Suche, „lange nicht gekocht“), farbige Tags, Favoriten, Bewertung, Kochverlauf mit Notizen, Suche über Titel, Zutaten, Tags und Notizen (Akzente egal, „Phrase“, -Ausschluss, `tag:`)
- **Zutatenbilder**: 1905 freigestellte Fotos (Studio-Look, auch im Dunkelmodus) neben jeder Zutat. Erkannt über rund 8000 Begriffe mit Mehrzahl, regionalen Namen (Paradeiser, Erdäpfel, Obers, Topfen …), englischen Namen und zusammengesetzten Wörtern. Liste und Synonyme: `data/ingredients/*.txt`, danach `node scripts/build-ingredients.mjs`
- **Skalieren und Umrechnen**: nach Portionen, nach Faktor oder nach einer Zutat („ich habe nur 300 g Mehl“), Brüche wie ½ und ¼, sinnvolles Runden, 1500 g → 1,5 kg, metrisch ↔ US. Deutsche Einzahl/Mehrzahl passt sich an („1 Zwiebel“ → „2 Zwiebeln“)
- **Kochmodus**: ein Schritt pro Bildschirm in großer Schrift, Bildschirm bleibt an, Bereitstellen-Liste, Zutaten des Schritts mit Menge, Zeiten im Text sind **Timer zum Antippen** (mehrere parallel, laufen in der ganzen App weiter, klingeln mit Ton, Vibration und Mitteilung), Temperaturen und Mengen per Tipp umrechnen, Wischen und Pfeiltasten, **Vorlesen** und **Sprachsteuerung** („weiter“, „zurück“, „Timer“), zum Schluss Bewertung und Notiz
- **Teilen**: als Text, Markdown, Kiepe-Datei, **gestaltetes PDF** (randloses Foto, zwei Spalten, QR-Code) auch als Kochbuch mit Titelblatt und Inhaltsverzeichnis, Druckansicht, **öffentlicher Link** mit Vorschau in Messengern und eigenem Kochmodus, jederzeit widerrufbar
- **Einkaufen**: Zutaten mit einem Tipp auf die Liste; was im **Vorrat** steht oder Grundzutat ist (Salz, Wasser), ist abgewählt. Gleiche Zutaten mehrerer Rezepte werden **zusammengerechnet** („800 g + 400 g → 1,2 kg · für A, B“), die Liste lässt sich **nach Rezept gruppieren**
- **Essensplan**: Wochenplan mit Vorschlägen für freie Abende, Zutaten der Woche auf die Liste, **Kalender-Abo** (ICS) und Push-Erinnerung am Vortag, wenn etwas Vorlauf braucht (über Nacht einweichen, auftauen, marinieren)
- **Mit KI (Workers AI, optional)**: Rezepte aus **Fotos und PDFs** abtippen lassen, **Nährwerte schätzen**, Rezepte **übersetzen**
- **KI-Bilder (Workers AI, optional)**: Rezeptfotos, Artikelfotos und **Icons im Kiepe-Look** per Knopfdruck erstellen (Icons werden automatisch freigestellt). Die Limits passen sich **von selbst** an: Die Instanz bleibt deutlich unter dem täglichen Freikontingent (auch mit Rezept-Scans), und jede Person bekommt einen fairen Anteil, der kleiner wird, je mehr Leute KI-Bilder nutzen. Im Admin-Bereich ein- und ausschaltbar, mit festen Limits oder ganz ohne, Admins auf Wunsch ausgenommen, Verbrauch pro Tag und Person sichtbar
- **Mehr**: weitere Fotos und **Fotos zu einzelnen Schritten** (auch im Kochmodus), **verknüpfte Rezepte** per `[[Pizzateig]]`, **Kommentare** in gemeinsamen Kochbüchern, **Entdecken** (neue Rezepte aus abonnierten Blogs: die Adresse genügt, Kiepe findet RSS/Atom oder liest bei Seiten ohne Feed die Sitemap; Vorschläge zum Start, Filter pro Blog), **alle Rezepte offline speichern**

### Erweiterungen
- **Eigene Erweiterungen hochladen**: eine Beschreibungsdatei (Manifest, JSON) unter **Einstellungen → Erweiterungen** hochladen, per Adresse laden oder einfügen. Vor dem Installieren zeigt Kiepe in Worten, was die Erweiterung darf
- Jede Erweiterung bekommt ein **eigenes Token mit feinen Rechten** (z. B. nur Rezepte lesen und den Essensplan ändern); Teilen, Einladungen, Konto und Admin sind immer gesperrt. Ein-/ausschalten, trennen, entfernen jederzeit
- **Webhooks** mit HMAC-Signatur für Essensplan, Rezepte und Listen, **Verbinden** per Einmal-Code (kein Token abtippen), **Links** auf Rezeptseite und im Essensplan
- Kiepe führt keinen fremden Code aus. Anleitung und Entwickler-Doku in der App unter `/erweiterungen` und in [docs/ERWEITERUNGEN.md](docs/ERWEITERUNGEN.md). Admins können Erweiterungen für die Instanz abschalten

### Technik
- **Apps für iPhone, iPad und Android**: nativer Client für deine Kiepe mit Widgets, Teilen-Menü, Live-Aktivität beim Einkaufen und Küchentimern, siehe [docs/APP.md](docs/APP.md)
- **PWA**: installierbar, offline nutzbar, Änderungen werden gesammelt und später gesendet. Desktop-Layout mit drei Spalten, Tastenkürzel, **Dunkelmodus**, Deutsch & Englisch
- **Designs**: Kiepe, Apple (wie eine native iOS-/macOS-App), Klar und Markt; dazu **Schriftgröße** und **hoher Kontrast** pro Gerät
- **Haushalt**: Wer im Haushalt ist, teilt automatisch alle Listen, Kochbücher und den Essensplan, auch alles Neue
- **Einstellungen** als übersichtliche Gruppen (Allgemein, Benachrichtigungen, Läden & Listen, Integrationen, Daten & Konto), mit Unterseiten und Zurück-Navigation
- **REST-API** mit persönlichen Zugangstokens (Bereiche `read`/`write`, widerrufbar), **OpenAPI** unter `/api/openapi.json`, dazu **Erweiterungen** mit eigenen Rechten und Webhooks (siehe oben)
- **Admin-Bereich**: Nutzer, Einladungen, Registrierung (Standard: aus), Instanzname & Akzentfarbe, E-Mail, KI-Bilder & Verbrauch, Katalog, Statistik, Protokoll, Token
- Datenexport (DSGVO), Import, Konto löschen. Impressum und Datenschutzerklärung hinterlegbar (`/impressum`, `/datenschutz`)
- **Automatische Updates** für Installationen über den Deploy-Knopf (siehe [DEPLOY.md](DEPLOY.md#kiepe-aktualisieren))

## Installation

1. Öffne **Deploy to Cloudflare** oben auf dieser Seite. Du brauchst ein eigenes Cloudflare-Konto. Die [Installationsanleitung](DEPLOY.md) erklärt die Felder und die Einrichtung per Kommandozeile.
2. Öffne nach dem Deployment die Adresse deines Workers und erstelle gleich das erste Konto. Es erhält die Admin-Rechte.
3. Lege eine Liste an. Lade deinen Haushalt dauerhaft ein oder wähle **Für Einkauf teilen**, um für 24 Stunden einen Gastlink zu erstellen.

Die Web-App und die API laufen in einem Cloudflare Worker. D1 speichert die Daten, Durable Objects synchronisieren die Listen. Die [mobilen Apps](docs/APP.md) verbinden sich mit deiner eigenen Installation und benötigen mindestens Kiepe 1.2.0.

## Apps für iPhone, iPad und Android

Kiepe gibt es auch als richtige App: mit Widgets, Teilen-Menü, Küchentimern und Einkaufszettel auf dem Sperrbildschirm, auch ohne Netz.

| Gerät | Download | Installieren |
|---|---|---|
| iPhone, iPad (ab iOS 17) | [Kiepe.ipa](https://github.com/EinfachRuwen/kiepe/releases/download/app/Kiepe.ipa) | mit SideStore oder AltStore öffnen |
| Android (ab 7) | [Kiepe.apk](https://github.com/EinfachRuwen/kiepe/releases/download/app/Kiepe.apk) | laden, öffnen, Installation aus dieser Quelle erlauben |

Updates in SideStore: unter **Sources** diese Quelle hinzufügen: `https://github.com/EinfachRuwen/kiepe/releases/download/app/sidestore.json`

Die App braucht Kiepe ab Version 1.2.0. Mit einer älteren sagt sie beim Anmelden, dass Kiepe aktualisiert werden muss, siehe [Kiepe aktualisieren](DEPLOY.md#kiepe-aktualisieren). Alles Weitere: [Anleitung zur App](docs/APP.md).

## Entwicklung

Für Workers AI meldest du dich mit `npx wrangler login` an. Wenn du ohne Cloudflare-Anmeldung arbeitest, kommentiere den Block `ai` in `wrangler.jsonc` vorübergehend aus.

Starte zuerst den Worker im Projektverzeichnis.

```bash
npm ci
npm run db:migrate:local
npm run preview
```

Öffne [localhost:8787](http://localhost:8787). `npm run preview` baut das Frontend und startet Wrangler. Lass diesen Prozess laufen. Für Änderungen am Frontend startest du in einem **zweiten Terminal** im selben Verzeichnis `npm run dev` und öffnest die von Vite angezeigte Adresse.

Mit `npm test` führst du die Tests aus. `npm run check` prüft zusätzlich die Typen und baut die App.

Katalog ändern: `data/catalog.txt` bearbeiten, dann `npm run catalog:build && npm run icons:build`.

## KI-Assistenten (MCP)

In Kiepe unter **Einstellungen → Integrationen → API & MCP** ein Token erzeugen. Endpunkt: `https://DEINE-ADRESSE/mcp` (Streamable HTTP), Header `Authorization: Bearer kp_…`.

Werkzeuge für Listen und Artikel: `list_lists`, `get_list`, `create_list`, `update_list` (umbenennen, archivieren, Laden, Budget), `delete_list`, `apply_template`, `quick_add` (Freitext, Liste per Name), `add_items`, `update_item` (Angabe, Fälligkeit, Preis, Wiederholung, Vorrat, Stückzahl), `remove_items`, `complete_item`, `complete_items` (mehrere, alle, Erledigte wegräumen), `get_list_activity`, `get_list_history`, `search_catalog`, `notify_list`.

Werkzeuge für Einkauf und Preise: `scan_receipt`, `apply_receipt` (Kassenbon übernehmen), `get_prices`, `get_price_trends`, `list_stores`, `create_store`, `update_store`, `delete_store` (Läden und Reihenfolge der Gänge), `get_stats`, `get_purchase_history`, `get_repurchase_suggestions`.

Werkzeuge für eigene Wörter (Meine Artikel): `get_articles`, `list_unassigned_products`, `assign_products`, `rename_article`, `merge_articles`. Ein Kassenbon kennt „Saskia Mineralwasser medium“, du schreibst „Wasser“: Kiepe trennt Bon-Zeile, Produkt und dein Wort, damit Bald wieder nötig, Preise und Statistik dein Wort zeigen. Rabatte werden mit dem Produkt verrechnet, Pfand und Tüten zählen nie als Kauf. Konzept: [docs/konzept/ARTIKEL-UND-PRODUKTE.md](docs/konzept/ARTIKEL-UND-PRODUKTE.md).

Bon-Ablage (alle Kassenbons und Rechnungen mit Original, Fristen und Export): `save_receipt`, `search_receipts`, `get_receipt`, `update_receipt`, `set_receipt_lines`, `get_receipt_summary`, `delete_receipt`. Automatischer Import per REST (z. B. Home Assistant): siehe [docs/BONS.md](docs/BONS.md).

Werkzeuge für den Alltag: `get_today` (wie der Heute-Bildschirm), `plan_meal`, `get_meal_plan`, `update_meal`, `delete_meal`, `meal_plan_to_list`, `suggest_meals` (ohne KI), `suggest_week_ai`, `what_can_i_cook` (nach Vorrat, auch „Reste verwerten“), `get_seasonal`.

Werkzeuge für Rezepte: `list_cookbooks`, `list_recipes` (Suche und Filter), `get_recipe` (auch skaliert und umgerechnet), `create_recipe`, `update_recipe`, `delete_recipe`, `duplicate_recipe`, `move_recipe`, `import_recipe` (Webseite samt Foto), `import_recipe_text`, `add_recipe_to_list`, `export_recipe` (Markdown/Text), `share_recipe` (öffentlicher Link), `translate_recipe`, `estimate_nutrition`, `add_recipe_photo`, `get_recipe_comments`, `add_recipe_comment`, `delete_recipe_comment`, `rename_recipe_tag`, `list_recipe_folders`, `create_recipe_folder`, `list_cookbook_members`, `invite_to_cookbook`, `log_cooked`.

Werkzeuge für Icons: `get_icon_style` (Stilvorlage im Kiepe-Look), `create_icon` (PNG/WebP/SVG, mit Prüfung und Größenlimit), `list_icons`, `delete_icon`.

Jedes Werkzeug hat einen Anzeigenamen und Hinweise für den Client (nur lesend, löscht etwas, greift aufs Web zu). Ein Token nur mit „lesen“ sieht nur die lesenden Werkzeuge.

Fertige Abläufe (Prompts, im Client meist als Befehl wählbar): `wocheneinkauf`, `woche_planen`, `rezept_erfassen`, `was_koche_ich`, `einkauf_abschliessen`.

Ressourcen zum Anhängen als Kontext: `kiepe://today`, `kiepe://mealplan/week`, `kiepe://list/{id}` (offene Artikel als Markdown), `kiepe://recipe/{id}` (Rezept als Markdown).

Claude Desktop (`claude_desktop_config.json`):
```json
{
  "mcpServers": {
    "kiepe": {
      "command": "npx",
      "args": ["-y", "mcp-remote", "https://DEINE-ADRESSE/mcp", "--header", "Authorization:${KIEPE_TOKEN}"],
      "env": { "KIEPE_TOKEN": "Bearer kp_DEIN_TOKEN" }
    }
  }
}
```
Clients mit eingebauter Remote-MCP-Unterstützung (z. B. Claude Code: `claude mcp add --transport http kiepe https://DEINE-ADRESSE/mcp --header "Authorization: Bearer kp_…"`) brauchen nur URL und Header.

## Siri & Kurzbefehle

### Fertige Kurzbefehle (iPhone, iPad, Mac)

Kiepe bringt sechs fertige, signierte Kurzbefehle mit – damit fühlt sich Kiepe auf dem iPhone an wie eine App, ohne eine zu sein. In Kiepe **`/kurzbefehle`** öffnen (auch über Einstellungen → Integrationen → Siri & Kurzbefehle), **„Kiepe-Code kopieren“** und **„Kiepe“ laden** tippen, beim Hinzufügen den Code einfügen, fertig. Adresse und Token muss man nirgends abtippen.

| Kurzbefehl | Was er kann |
| --- | --- |
| **Kiepe** | alles in einem: Liste ansehen und abhaken, Neues eintragen, Heute & Essensplan, Rezepte suchen/planen/auf die Liste, Kassenbon fotografieren, Einkauf melden. Im Teilen-Menü erkennt er selbst, ob ein Link, Text, Foto oder PDF ein Rezept, ein Kassenbon oder Einkauf ist |
| **Auf die Einkaufsliste** | „Hey Siri, Auf die Einkaufsliste“ → „Milch, zwei Kilo Äpfel und Brot“ |
| **Rezept an Kiepe** | Rezept aus Safari, Instagram, TikTok, Foto, PDF oder Zwischenablage speichern |
| **Bon an Kiepe** | Kassenbon als PDF oder Foto ablegen |
| **Was gibt es heute** | sagt, was heute auf dem Essensplan steht |
| **Ich gehe einkaufen** | sagt den anderen Bescheid und zeigt, was fehlt (ideal als Automation am Supermarkt) |

Anleitung, Sicherheit, Erkennung beim Teilen, Schnittstelle `/api/shortcut/*` sowie Bauen und Signieren: **[docs/KURZBEFEHLE.md](docs/KURZBEFEHLE.md)**.

### Eigene Kurzbefehle

In Kiepe unter **Einstellungen → Integrationen → Siri & Kurzbefehle** stehen der Link und die API-Vorlage für deine Listen zum Kopieren.

**1. Per Link** (öffnet Kiepe, du musst im Browser angemeldet sein):
```
https://DEINE-ADRESSE/add?list=Einkauf&item=Milch
https://DEINE-ADRESSE/add?list=Einkauf&item=2%20kg%20Äpfel&item=Brot
https://DEINE-ADRESSE/add?text=Milch,%20Brot%20und%20Eier        # ohne list: Standardliste
```
`list` ist die ID oder der Name der Liste (Groß/klein und Umlaute egal, der Anfang des Namens reicht). Kommt der Link von einer fremden Webseite, fragt Kiepe vor dem Hinzufügen nach.

**2. Im Hintergrund per API** (Siri antwortet, Kiepe bleibt zu), mit einem Token, das Listen ändern darf:
```bash
curl -X POST "https://DEINE-ADRESSE/api/add?format=text" \
  -H "Authorization: Bearer kp_…" -H "Content-Type: application/json" \
  -d '{"list":"Einkauf","text":"2 kg Äpfel, Milch und Brot"}'
# → 2 kg Äpfel, Milch und Brot stehen jetzt auf „Einkauf“.
```
Ohne `format=text` kommt JSON (`list`, `added`, `message`). Optionaler Header `Idempotency-Key` verhindert Doppel bei Wiederholungen.

**Kurzbefehl-Vorlage (iPhone, Kurzbefehle-App)**
1. Aktion **Text diktieren** (oder **Nach Eingabe fragen**, Frage „Was fehlt?“).
2. Aktion **Inhalte von URL abrufen**: URL `https://DEINE-ADRESSE/api/add?format=text`, Methode **POST**, Header `Authorization` = `Bearer kp_…`, Haupttext **JSON** mit `list` = `Einkauf` und `text` = *Diktierter Text*.
3. Aktion **Text sprechen** mit *Inhalte der URL*.
4. Kurzbefehl z. B. „Auf die Einkaufsliste“ nennen → „Hey Siri, auf die Einkaufsliste“.

## Home Assistant

Die Custom Integration liegt in [`custom_components/kiepe`](custom_components/kiepe) (HACS-kompatibel, `hacs.json` im Repo-Root).

**Installation über HACS (benutzerdefiniertes Repository)**
1. HACS → ⋮ → *Benutzerdefinierte Repositories* → URL `https://github.com/EinfachRuwen/kiepe`, Typ **Integration** → *Hinzufügen*.
2. „Kiepe“ in HACS suchen → *Herunterladen* → Home Assistant neu starten.

**Manuell**: den Ordner `custom_components/kiepe` aus diesem Repo nach `config/custom_components/kiepe` kopieren und Home Assistant neu starten.

**Einrichten**
1. In Kiepe: *Einstellungen → Integrationen → API & MCP* → Token erzeugen, Haken bei „darf Listen ändern“.
2. In Home Assistant: *Einstellungen → Geräte & Dienste → Integration hinzufügen → Kiepe*, Adresse (z. B. `https://einkauf.example.org`) und Token eintragen.

Ergebnis: jede Kiepe-Liste als **To-do-Liste** (`todo.…`: hinzufügen, abhaken, umbenennen, Menge als Beschreibung, Fälligkeit, löschen), ein Sensor **„Offene Artikel“** pro Liste (Attribut `items`), Abfrage alle 30 s (in den Optionen änderbar, 10–3600 s). Dienst **`kiepe.notify`** benachrichtigt die anderen Mitglieder per Push:

```yaml
action: kiepe.notify
data:
  entity_id: todo.einkauf
  type: going          # going | done | add_request | changed | message
  # message: "Brauchen wir noch Milch?"   # bei type: message
```
Beispiel: Wenn du den Supermarkt betrittst (Zone), automatisch „Ich gehe einkaufen“ senden.
Neue Listen erscheinen automatisch; Artikel aus Home Assistant (z. B. per Sprachassistent „Füge Milch zu Einkauf hinzu“) landen mit Erkennung und ohne Doppel in Kiepe.

## English

**Kiepe** is a self-hosted shared shopping list app that runs entirely on Cloudflare (one Worker with static assets, D1, Durable Objects). Deploy it with the button above, open the URL and create the first account, it becomes the admin. Sign-up is closed by default; invite people by link or email.

Highlights: a full recipe manager (import from links, text and other apps' ZIP exports, cookbooks shared with roles, smart folders, scaling by servings or by ingredient, metric/US conversion, a step-by-step cooking mode with tap-to-start timers, read-aloud and voice control, designed PDFs, public links), realtime shared lists, big icon tiles, 1578-item catalog (German/English, about 2000 synonyms), smart input parsing („2 kg apples, 3x milk“), typo tolerance and per-account learning, quantity suggestions when adding items, a quantity stepper on each tile, multi-step undo, recipes with URL import and scaling, meal plan, pantry and templates, loyalty cards with barcodes, Web Push notifications, offline-capable PWA with dark mode, native iOS and Android apps ([docs/APP.md](docs/APP.md)), admin area, REST API with personal access tokens and an MCP server at `/mcp`.

**Native apps** for iPhone/iPad (iOS 17+, install [Kiepe.ipa](https://github.com/EinfachRuwen/kiepe/releases/download/app/Kiepe.ipa) with SideStore or AltStore) and Android 7+ ([Kiepe.apk](https://github.com/EinfachRuwen/kiepe/releases/download/app/Kiepe.apk)). They need Kiepe 1.2.0 or newer.

New in this version: quantity and note suggestions for every catalog item, **quick share for a shopping trip** (24-hour guest link with QR code, one tap, revocable), **„Needed again soon“**: Kiepe learns your repurchase rhythm from your own history (weekly, alternating, regular, irregular) and suggests items once it has seen enough, after a learning phase of at least 3 weeks and 3 purchases per item. **Extensions**: upload a manifest (JSON) under Settings → Extensions; each extension gets its own token with fine-grained permissions, signed webhooks, a one-time-code connect flow and links on the recipe page and meal plan (guide: `docs/ERWEITERUNGEN.md`, in German). **Custom icons**: upload a picture (shrunk to 256 px in the browser) or let an AI assistant create icons via MCP (`get_icon_style`, `create_icon`, `list_icons`, `delete_icon`, with strict validation). MCP also exposes statistics and repurchase data (`get_stats`, `get_purchase_history`, `get_repurchase_suggestions`). Grouped settings with sub-pages, light and dark.

Ready-made Apple Shortcuts (iPhone, iPad, Mac): open `/kurzbefehle` in Kiepe, get the all-in-one “Kiepe” shortcut (list, check off, add, today, meal plan, recipes, receipts, share-sheet detection of recipes/receipts/items) plus five helpers, then tap *Connect* – no URL or token to type. Details: [docs/KURZBEFEHLE.md](docs/KURZBEFEHLE.md) (German). Build your own: open `https://YOUR-HOST/add?list=Groceries&item=Milk` (signed in) or, in the background, `POST /api/add?format=text` with `Authorization: Bearer kp_…` and JSON `{"list":"Groceries","text":"2 kg apples, milk"}`. Settings → Integrations has copyable links and step-by-step instructions. Home Assistant: custom integration in `custom_components/kiepe` (HACS custom repository), one to-do entity and one “open items” sensor per list plus a `kiepe.notify` action.

Development: `npm install && npm run db:migrate:local && npm run build && npx wrangler dev`. Tests: `npm test`. Deployment and update guide (German): [DEPLOY.md](DEPLOY.md).

## Lizenz / License
MIT, siehe [LICENSE](LICENSE). Icons, Schrift und Bibliotheken: [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md).
