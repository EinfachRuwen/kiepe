<p align="center"><a href="README.md">English</a> · <b>Deutsch</b></p>

<p align="center">
  <img src="public/logo.svg" alt="Logo von Kiepe" width="96" height="96">
</p>

<h1 align="center">Kiepe</h1>

<p align="center"><b>Gemeinsame Einkaufsliste mit Kochbuch und Wochenplan, selbst gehostet auf Cloudflare.</b></p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/github/license/EinfachRuwen/kiepe?style=flat-square" alt="License"></a>
  <img src="https://img.shields.io/github/languages/top/EinfachRuwen/kiepe?style=flat-square" alt="Top language">
  <a href="https://github.com/EinfachRuwen/kiepe/commits"><img src="https://img.shields.io/github/last-commit/EinfachRuwen/kiepe?style=flat-square" alt="Last commit"></a>
  <a href="https://github.com/EinfachRuwen/kiepe/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/EinfachRuwen/kiepe/ci.yml?style=flat-square&label=build" alt="Build status"></a>
</p>

<p align="center">
  <a href="DEPLOY.md"><b>Installationsanleitung</b></a> · <a href="docs/APP.md"><b>Apps</b></a>
</p>

| Liste (hell) | Liste (dunkel) | Vorschläge beim Tippen |
|---|---|---|
| ![Einkaufsliste am Handy, hell](docs/screenshots/mobil-liste.png) | ![Einkaufsliste am Handy, dunkel](docs/screenshots/mobil-liste-dunkel.png) | ![Mengen-Vorschläge](docs/screenshots/mobil-vorschlaege.png) |

| Teilen per QR-Code | Einstellungen | Desktop |
|---|---|---|
| ![Für Einkauf teilen](docs/screenshots/mobil-teilen.png) | ![Einstellungen](docs/screenshots/mobil-einstellungen.png) | ![Desktop-Ansicht](docs/screenshots/desktop-liste.png) |

## Warum Kiepe

Du planst das Essen, Kiepe rechnet die Zutaten zusammen. Braucht ihr für zwei Rezepte 400 g und 800 g Kartoffeln, steht auf dem Einkaufszettel **1,2 kg Kartoffeln**. Was schon im Vorrat steht, lässt du beim Übertragen einfach weg. Wer gerade im Laden ist, öffnet die Liste per QR-Code und hakt ohne Konto ab, und alle anderen sehen die Änderungen sofort.

*Eine Kiepe ist ein geflochtener Korb, den man auf dem Rücken trägt.*

## Funktionen

| Funktion | Details |
|---|---|
| 🛒 **Gemeinsame Listen** | Rollen (Besitz, Bearbeiten, Nur lesen), Einladung per Link oder E-Mail, Echtzeit-Sync über WebSockets (Durable Objects) mit Polling als Rückfall |
| 🔗 **Für Einkauf teilen** | Ein Tipp erzeugt einen Gast-Link für 24 Stunden samt QR-Code. Gäste haken ab oder haken ab und ergänzen, ganz ohne Konto. Jederzeit widerrufbar |
| ✍️ **Schlaue Eingabe** | „2 kg Äpfel, 3x Milch fettarm und zwei Packungen Nudeln“ wird zu drei Artikeln mit Mengen. Verzeiht Tippfehler, versteht Einzahl, Mehrzahl und zusammengesetzte Wörter und lernt pro Konto aus Korrekturen |
| 📦 **Katalog** | 1578 Artikel in 26 Bereichen mit fast 2000 Synonymen und Dialektformen (Semmel, Schrippe, Weckle …), dazu Mengen-Vorschläge für jeden Artikel |
| 🔁 **Bald wieder nötig** | Lernt aus dem eigenen Einkaufsverlauf, in welchem Rhythmus ihr etwas kauft, und schlägt es nach einer Lernphase vor (mindestens 3 Wochen und 3 Käufe pro Artikel) |
| 🍲 **Rezepte & Kochbücher** | Import per Link (schema.org, Microdata oder Seitentext), von Instagram, TikTok, YouTube, Pinterest und mehr, aus eingefügtem Text, aus Exporten anderer Apps und aus Osta-PDFs. Gemeinsame Kochbücher mit Rollen, Ordnern und intelligenten Ordnern |
| ⚖️ **Skalieren** | Nach Portionen, nach Faktor oder nach einer Zutat („ich habe nur 300 g Mehl“), Brüche, sinnvolles Runden, metrisch ↔ US |
| 👩‍🍳 **Kochmodus** | Ein Schritt pro Bildschirm, Bildschirm bleibt an, Timer zum Antippen, die in der ganzen App weiterlaufen, Vorlesen und Sprachsteuerung |
| 📅 **Essensplan** | Wochenplan mit Vorschlägen, Zutaten der Woche auf die Liste, Kalender-Abo (ICS) und eine Erinnerung am Vortag, wenn etwas Vorlauf braucht (einweichen, auftauen, marinieren) |
| 🤖 **KI, wenn du willst** | Workers AI tippt Rezepte aus Fotos und PDFs ab, schätzt Nährwerte, übersetzt Rezepte und erstellt Bilder und Icons, mit automatischen Tageslimits |
| 🧩 **Integrationen** | REST-API mit persönlichen Tokens und OpenAPI, MCP-Server für KI-Assistenten, Kurzbefehle, Home Assistant, Erweiterungen mit eigenen Rechten und signierten Webhooks |
| 📱 **Apps & PWA** | Installierbare PWA, die auch offline funktioniert, dazu native Apps für iPhone, iPad und Android mit Widgets und Küchentimern |
| 🎨 **Ganz nach deinem Geschmack** | Vier Designs (Kiepe, Apple, Klar, Markt), Dunkelmodus, Schriftgröße und hoher Kontrast pro Gerät, eigene Artikel-Icons |
| 🛡️ **Verwaltung & Datenschutz** | Registrierung standardmäßig aus, Admin-Bereich, Datenexport (DSGVO), Konto löschen, eigenes Impressum und eigene Datenschutzerklärung |

## Schnellstart

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/EinfachRuwen/kiepe)

1. Auf **Deploy to Cloudflare** klicken. Du brauchst ein eigenes Cloudflare-Konto; für eine Familie oder WG reicht der kostenlose Workers-Tarif.
2. Direkt nach dem Deployment die Adresse deines Workers öffnen und das erste Konto anlegen. **Das erste Konto erhält die Admin-Rechte.**
3. Eine Liste anlegen. Den Haushalt dauerhaft einladen oder mit **Für Einkauf teilen** einen Gast-Link für 24 Stunden erstellen.

Web-App und API laufen in einem Cloudflare Worker. D1 speichert die Daten, Durable Objects synchronisieren die Listen. Die ausführliche Anleitung mit allen Feldern, dem Weg über die Kommandozeile und automatischen Updates steht in [DEPLOY.md](DEPLOY.md).

<details>
<summary><b>Konfiguration</b></summary>

| Name | Art | Bedeutung |
|---|---|---|
| `RESEND_API_KEY` | Secret, optional | API-Schlüssel von resend.com für Einladungen, Passwort-Links und den täglichen E-Mail-Überblick. Mit `none` läuft Kiepe ohne E-Mail; Einladungslinks erscheinen dann zum Kopieren |
| `EMAIL_FROM` | Variable, optional | Absender, z. B. `Kiepe <kiepe@example.org>`. Lässt sich auch später im Admin-Bereich setzen |
| `PUBLIC_URL` | Variable, empfohlen | Deine öffentliche Adresse, gebraucht für Links im täglichen E-Mail-Überblick |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | optional | Nur, um vorhandene Web-Push-Schlüssel weiterzuverwenden. Sonst erzeugt Kiepe beim ersten Start eigene |

</details>

## Apps für iPhone, iPad und Android

Native Apps für deine eigene Kiepe: mit Widgets, Teilen-Menü, Küchentimern und dem Einkaufszettel auf dem Sperrbildschirm, auch ohne Netz.

| Gerät | Download | Installieren |
|---|---|---|
| iPhone, iPad (ab iOS 17) | [Kiepe.ipa](https://github.com/EinfachRuwen/kiepe/releases/download/app/Kiepe.ipa) | mit SideStore oder AltStore öffnen |
| Android (ab 7) | [Kiepe.apk](https://github.com/EinfachRuwen/kiepe/releases/download/app/Kiepe.apk) | laden, öffnen, Installation aus dieser Quelle erlauben |

Updates in SideStore: unter **Sources** die Quelle `https://github.com/EinfachRuwen/kiepe/releases/download/app/sidestore.json` hinzufügen. Die Apps brauchen Kiepe ab Version 1.2.0. Mehr dazu in der [Anleitung zur App](docs/APP.md).

## KI-Assistenten (MCP)

In Kiepe unter **Einstellungen → Integrationen → API & MCP** ein Token erzeugen. Endpunkt: `https://DEINE-ADRESSE/mcp` (Streamable HTTP), Header `Authorization: Bearer kp_…`.

Die Werkzeuge decken Listen und Artikel, Kassenbons und Preise, den Essensplan, Rezepte und Kochbücher sowie Icons ab. Ein Token nur mit Leserecht sieht nur die lesenden Werkzeuge. Dazu kommen fertige Abläufe (`wocheneinkauf`, `woche_planen`, `rezept_erfassen`, `was_koche_ich`, `einkauf_abschliessen`) und Ressourcen wie `kiepe://today`.

<details>
<summary><b>Claude verbinden</b></summary>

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

Claude Code:

```bash
claude mcp add --transport http kiepe https://DEINE-ADRESSE/mcp --header "Authorization: Bearer kp_…"
```

</details>

## Siri & Kurzbefehle

Kiepe bringt sechs fertige, signierte Kurzbefehle für iPhone, iPad und Mac mit. In Kiepe `/kurzbefehle` öffnen, den Kiepe-Code kopieren, den Kurzbefehl **Kiepe** laden und beim Hinzufügen den Code einfügen. Adresse und Token musst du nirgends abtippen. Alles Weitere: [docs/KURZBEFEHLE.md](docs/KURZBEFEHLE.md).

<details>
<summary><b>Eigene Kurzbefehle bauen</b></summary>

Per Link (im Browser angemeldet):

```
https://DEINE-ADRESSE/add?list=Einkauf&item=Milch
```

Oder im Hintergrund mit einem Token, das Listen ändern darf:

```bash
curl -X POST "https://DEINE-ADRESSE/api/add?format=text" \
  -H "Authorization: Bearer kp_…" -H "Content-Type: application/json" \
  -d '{"list":"Einkauf","text":"2 kg Äpfel, Milch und Brot"}'
```

Ohne `format=text` kommt JSON zurück. Der optionale Header `Idempotency-Key` verhindert Doppel bei Wiederholungen.

</details>

## Home Assistant

Die Custom Integration liegt in [`custom_components/kiepe`](custom_components/kiepe). Installieren lässt sie sich über HACS als benutzerdefiniertes Repository (`https://github.com/EinfachRuwen/kiepe`, Typ **Integration**) oder indem du den Ordner nach `config/custom_components/kiepe` kopierst.

Jede Kiepe-Liste wird in Home Assistant zur **To-do-Liste**, dazu kommen ein Sensor „Offene Artikel“ pro Liste und die Aktion `kiepe.notify`:

```yaml
action: kiepe.notify
data:
  entity_id: todo.einkauf
  type: going          # going | done | add_request | changed | message
```

## Entwicklung

```bash
npm ci
npm run db:migrate:local
npm run preview      # baut das Frontend und startet Wrangler auf localhost:8787
npm run dev          # im zweiten Terminal: Vite mit Hot Reload
npm test             # Tests
npm run check        # Typen, Tests und Build
```

Für Workers AI meldest du dich mit `npx wrangler login` an. Ohne Cloudflare-Anmeldung kommentierst du den Block `ai` in `wrangler.jsonc` vorübergehend aus.

## Technik

Cloudflare Workers · D1 · Durable Objects · Workers AI (optional) · Hono · Preact · Vite · TypeScript · Expo / React Native für die Apps

## Lizenz

[MIT](LICENSE). Icons, Schrift und Bibliotheken: [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md).

---

<p align="center"><sub>Gefällt's dir? Du kannst mich <a href="https://ko-fi.com/ruwig">auf Ko-fi unterstützen</a> ☕</sub></p>
