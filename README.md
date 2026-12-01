# Kiepe

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/EinfachRuwen/kiepe)

**Kiepe** (die Kiepe: der geflochtene Rückentragekorb) ist eine selbst gehostete App für gemeinsame Einkaufslisten.
Sie läuft komplett auf Cloudflare (ein Worker mit statischen Assets, D1, Durable Objects) und lässt sich mit einem Klick installieren.

| Mobil | Vorschläge beim Tippen | Desktop |
|---|---|---|
| ![Liste mobil](docs/screenshots/mobil-liste.png) | ![Vorschläge](docs/screenshots/mobil-vorschlaege.png) | ![Desktop](docs/screenshots/desktop-liste.png) |

## Deutsch

### Was Kiepe kann
- **Listen teilen** mit Rollen (Besitz, Bearbeiten, Nur lesen), Einladung per Link oder E-Mail, **Echtzeit-Sync** über WebSockets (Durable Objects) mit Polling-Rückfall
- **Gast-Links ohne Konto**: Liste für einen Einkauf freigeben (nur ansehen / abhaken / abhaken & hinzufügen), mit Ablauf (24 h, 7 Tage, 30 Tage, unbegrenzt), QR-Code und Widerruf
- **Als Text teilen** mit einem Tipp – saubere Liste mit Mengen, nach Bereichen gruppiert
- **Große Icon-Kacheln**: antippen = auf die Liste, nochmal antippen = gekauft; „Zuletzt verwendet“, Katalog nach Bereichen
- **1578 Artikel** in 26 Bereichen (Lebensmittel, Drogerie, Haushalt, Baby, Tier, Baumarkt, Garten, Büro, Elektronik, Kleidung, Party …) mit fast 2000 Synonymen und Dialektformen (Semmel/Schrippe/Weckle, Paradeiser, Erdäpfel, Rüebli …)
- **Schlaue Erkennung**: „2 kg Äpfel, 3x Milch fettarm und zwei Packungen Nudeln“ wird zu drei Artikeln mit Mengen; Tippfehler (Damerau-Levenshtein + Trigramme), Singular/Plural, Komposita („Dinkelvollkornbrot“ → Brot-Icon), lernt aus Korrekturen pro Konto
- **Mengen-Stepper** direkt auf der Kachel (+/−), **mehrstufiges Rückgängig** (bis zu 20 Schritte pro Liste, Strg/⌘+Z)
- Artikel-Details: Menge/Angabe, Foto, Preis, Fälligkeit, Wiederholung (z. B. alle 14 Tage), eigenes Icon und eigener Bereich
- **Bereichs-Reihenfolge** pro Liste oder pro Geschäft (Gang-Reihenfolge deines Ladens); Kiepe **lernt sie pro Geschäft** aus der Reihenfolge, in der ihr abhakt (Geschäft oben in der Liste wählen, abschaltbar unter Einstellungen → Geschäfte)
- **Drag & Drop**: bei „Eigene Reihenfolge“ Artikel am Griff ziehen (Maus, Touch oder Pfeiltasten), für alle live synchronisiert
- **Benachrichtigungen**: „Ich gehe einkaufen“, „Einkauf erledigt“, „Fehlt noch was?“, eigene Nachricht – per Web Push und im Verlauf; optional täglicher E-Mail-Überblick
- **Rezepte**: Import per Link (schema.org/Recipe), Portionen skalieren, Zutaten auf die Liste; **Essensplan** für die Woche
- **Vorrat** (Bestand: voll/genug/wenig/leer, Leeres mit einem Tipp auf die Einkaufsliste) und **Vorlagen** (z. B. Wocheneinkauf)
- **Kundenkarten** (EAN-13, Code 128, QR) mit Kamera-Scan, **Strichcode-Scan** für Artikel (Open Food Facts)
- Spracheingabe, Liste einfügen, als Text teilen, Budget & Preise, Statistik und Einkaufsverlauf
- **PWA**: installierbar, offline nutzbar, Änderungen werden offline gesammelt und später gesendet; Desktop-Layout mit drei Spalten, Tastenkürzel, Dunkelmodus, Deutsch & Englisch
- **Admin-Bereich**: Nutzer, Einladungen, Registrierung (Standard: **aus**), Instanzname & Akzentfarbe, E-Mail-Versand inkl. Test, Katalog-Pflege, Statistik, Protokoll, Token-Übersicht
- **REST-API** mit persönlichen Zugangstokens (Bereiche `read`/`write`, widerrufbar), **OpenAPI** unter `/api/openapi.json`, **MCP-Server** unter `/mcp`
- Datenexport (DSGVO), Import, Konto löschen; **Impressum und Datenschutzerklärung** als Link oder Markdown hinterlegbar (`/impressum`, `/datenschutz`)
- **Home Assistant**: jede Liste als To-do-Liste, Sensor „offene Artikel“, Dienst `kiepe.notify` (siehe unten)
- **Automatische Updates** für Installationen über den Deploy-Knopf (GitHub Actions, siehe [DEPLOY.md](DEPLOY.md#kiepe-aktualisieren))

### Installation
Siehe **[DEPLOY.md](DEPLOY.md)** – Kurzfassung: Knopf oben drücken, Formular ausfüllen, die Adresse öffnen, erstes Konto anlegen (wird Admin).

### Entwicklung
```bash
npm install
npm run db:migrate:local
npm run build && npx wrangler dev   # http://localhost:8787
npm run dev                          # Vite mit Hot Reload (Proxy auf wrangler dev)
npm test                             # Parser-, Erkennungs-, Strichcode- und Rezept-Tests
npm run typecheck
```
Katalog ändern: `data/catalog.txt` bearbeiten, dann `npm run catalog:build && npm run icons:build`.

### KI-Assistenten (MCP)
In Kiepe unter **Einstellungen → API & MCP** ein Token erzeugen. Endpunkt: `https://DEINE-ADRESSE/mcp` (Streamable HTTP), Header `Authorization: Bearer kp_…`.
Werkzeuge: `list_lists`, `get_list`, `create_list`, `add_items`, `remove_items`, `complete_item`, `search_catalog`, `list_recipes`, `import_recipe`, `add_recipe_to_list`, `notify_list`.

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

### Siri & Kurzbefehle

In Kiepe unter **Einstellungen → Siri & Kurzbefehle** stehen der Link und die API-Vorlage für deine Listen zum Kopieren.

**1. Per Link** (öffnet Kiepe, du musst im Browser angemeldet sein):
```
https://DEINE-ADRESSE/add?list=Einkauf&item=Milch
https://DEINE-ADRESSE/add?list=Einkauf&item=2%20kg%20Äpfel&item=Brot
https://DEINE-ADRESSE/add?text=Milch,%20Brot%20und%20Eier        # ohne list: Standardliste
```
`list` ist die ID oder der Name der Liste (Groß/klein und Umlaute egal, der Anfang des Namens reicht). Kommt der Link von einer fremden Webseite, fragt Kiepe vor dem Hinzufügen nach.

**2. Im Hintergrund per API** (Siri antwortet, Kiepe bleibt zu) – mit einem Token, das Listen ändern darf:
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

### Home Assistant

Die Custom Integration liegt in [`custom_components/kiepe`](custom_components/kiepe) (HACS-kompatibel, `hacs.json` im Repo-Root).

**Installation über HACS (benutzerdefiniertes Repository)**
1. HACS → ⋮ → *Benutzerdefinierte Repositories* → URL `https://github.com/EinfachRuwen/kiepe`, Typ **Integration** → *Hinzufügen*.
2. „Kiepe“ in HACS suchen → *Herunterladen* → Home Assistant neu starten.

**Manuell**: den Ordner `custom_components/kiepe` aus diesem Repo nach `config/custom_components/kiepe` kopieren und Home Assistant neu starten.

**Einrichten**
1. In Kiepe: *Einstellungen → API & MCP* → Token erzeugen, Haken bei „darf Listen ändern“.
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

**Kiepe** is a self-hosted shared shopping list app that runs entirely on Cloudflare (one Worker with static assets, D1, Durable Objects). Deploy it with the button above, open the URL and create the first account – it becomes the admin. Sign-up is closed by default; invite people by link or email.

Highlights: realtime shared lists, big icon tiles, 1578-item catalog (German/English, ~2000 synonyms), smart input parsing (“2 kg apples, 3x milk”), typo tolerance and per-account learning, recipes with URL import and scaling, meal plan, pantry and templates, loyalty cards with barcodes, Web Push notifications, offline-capable PWA, admin area, REST API with personal access tokens and an MCP server at `/mcp`.

New: guest links without an account (view / tick off / add, with expiry, QR code and revocation), one-tap share as text, legal notice & privacy policy pages (link or Markdown), automatic updates for deploy-button copies via GitHub Actions, version and update hint in the admin area, and a Home Assistant custom integration (`custom_components/kiepe`, HACS custom repository `https://github.com/EinfachRuwen/kiepe`, type Integration) with one to-do entity and one “open items” sensor per list plus a `kiepe.notify` action.

Siri & Shortcuts: open `https://YOUR-HOST/add?list=Groceries&item=Milk` (signed in) or, in the background, `POST /api/add?format=text` with `Authorization: Bearer kp_…` and JSON `{"list":"Groceries","text":"2 kg apples, milk"}` – Siri can speak the plain-text reply. Settings → Siri & Shortcuts has copyable links and step-by-step instructions. Also new: a +/− quantity stepper on each tile, multi-step undo (up to 20 steps per list, Ctrl/⌘+Z), drag & drop sorting (sort mode “Custom order”) and a per-store section order that Kiepe learns from the order you tick items off (pick the store at the top of the list).

Development: `npm install && npm run db:migrate:local && npm run build && npx wrangler dev`. Tests: `npm test`. Deployment and update guide (German): [DEPLOY.md](DEPLOY.md).

## Lizenz / License
MIT – siehe [LICENSE](LICENSE). Icons, Schrift und Bibliotheken: [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md).
