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
- **Große Icon-Kacheln**: antippen = auf die Liste, nochmal antippen = gekauft; „Zuletzt verwendet“, Katalog nach Bereichen
- **1578 Artikel** in 26 Bereichen (Lebensmittel, Drogerie, Haushalt, Baby, Tier, Baumarkt, Garten, Büro, Elektronik, Kleidung, Party …) mit fast 2000 Synonymen und Dialektformen (Semmel/Schrippe/Weckle, Paradeiser, Erdäpfel, Rüebli …)
- **Schlaue Erkennung**: „2 kg Äpfel, 3x Milch fettarm und zwei Packungen Nudeln“ wird zu drei Artikeln mit Mengen; Tippfehler (Damerau-Levenshtein + Trigramme), Singular/Plural, Komposita („Dinkelvollkornbrot“ → Brot-Icon), lernt aus Korrekturen pro Konto
- Artikel-Details: Menge/Angabe, Foto, Preis, Fälligkeit, Wiederholung (z. B. alle 14 Tage), eigenes Icon und eigener Bereich
- **Bereichs-Reihenfolge** pro Liste oder pro Geschäft (Gang-Reihenfolge deines Ladens)
- **Benachrichtigungen**: „Ich gehe einkaufen“, „Einkauf erledigt“, „Fehlt noch was?“, eigene Nachricht – per Web Push und im Verlauf; optional täglicher E-Mail-Überblick
- **Rezepte**: Import per Link (schema.org/Recipe), Portionen skalieren, Zutaten auf die Liste; **Essensplan** für die Woche
- **Vorrat** (Bestand: voll/genug/wenig/leer, Leeres mit einem Tipp auf die Einkaufsliste) und **Vorlagen** (z. B. Wocheneinkauf)
- **Kundenkarten** (EAN-13, Code 128, QR) mit Kamera-Scan, **Strichcode-Scan** für Artikel (Open Food Facts)
- Spracheingabe, Liste einfügen, als Text teilen, Budget & Preise, Statistik und Einkaufsverlauf
- **PWA**: installierbar, offline nutzbar, Änderungen werden offline gesammelt und später gesendet; Desktop-Layout mit drei Spalten, Tastenkürzel, Dunkelmodus, Deutsch & Englisch
- **Admin-Bereich**: Nutzer, Einladungen, Registrierung (Standard: **aus**), Instanzname & Akzentfarbe, E-Mail-Versand inkl. Test, Katalog-Pflege, Statistik, Protokoll, Token-Übersicht
- **REST-API** mit persönlichen Zugangstokens (Bereiche `read`/`write`, widerrufbar), **OpenAPI** unter `/api/openapi.json`, **MCP-Server** unter `/mcp`
- Datenexport (DSGVO), Import, Konto löschen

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

## English

**Kiepe** is a self-hosted shared shopping list app that runs entirely on Cloudflare (one Worker with static assets, D1, Durable Objects). Deploy it with the button above, open the URL and create the first account – it becomes the admin. Sign-up is closed by default; invite people by link or email.

Highlights: realtime shared lists, big icon tiles, 1578-item catalog (German/English, ~2000 synonyms), smart input parsing (“2 kg apples, 3x milk”), typo tolerance and per-account learning, recipes with URL import and scaling, meal plan, pantry and templates, loyalty cards with barcodes, Web Push notifications, offline-capable PWA, admin area, REST API with personal access tokens and an MCP server at `/mcp`.

Development: `npm install && npm run db:migrate:local && npm run build && npx wrangler dev`. Tests: `npm test`. Deployment guide (German): [DEPLOY.md](DEPLOY.md).

## Lizenz / License
MIT – siehe [LICENSE](LICENSE). Icons, Schrift und Bibliotheken: [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md).
