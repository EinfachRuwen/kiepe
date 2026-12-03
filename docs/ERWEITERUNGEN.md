# Erweiterungen für Kiepe

Mit Erweiterungen verbindest du Kiepe mit anderen Programmen: deinem Wochenplaner, einem Kalender, einer Hausautomation oder einem eigenen kleinen Dienst. Eine Erweiterung ist eine kleine Beschreibungsdatei (das **Manifest**), die du in Kiepe hochlädst. Sie sagt, was die Erweiterung darf, wohin Kiepe Bescheid geben soll, wenn sich etwas ändert, und welche Links in der App erscheinen.

Kiepe führt dabei **keinen fremden Code** aus. Die eigentliche Arbeit macht der Dienst der Erweiterung auf seinem eigenen Server. Kiepe gibt ihm nur einen Zugang mit genau den Rechten, denen du zugestimmt hast, und schickt ihm Ereignisse (Webhooks).

Diese Anleitung hat zwei Teile: erst für alle, die eine Erweiterung benutzen wollen, dann für alle, die eine schreiben wollen.

## Eine Erweiterung installieren

1. In Kiepe **Einstellungen → Erweiterungen** öffnen.
2. Die Manifest-Datei wählen (`.json`), ihre Adresse einfügen (z. B. `https://beispiel.de/kiepe-erweiterung.json`) oder den Text des Manifests einfügen.
3. Kiepe zeigt, was die Erweiterung möchte: welche Rechte, an welche Adresse Ereignisse gehen, wohin „Verbinden“ führt. Erst wenn du auf **Installieren** tippst, passiert etwas.
4. **Verbinden** tippen. Kiepe öffnet die Seite der Erweiterung mit einem einmaligen Code, der 10 Minuten gilt. Die Erweiterung holt sich damit ihren Zugang ab und schickt dich zurück. Erweiterungen ohne Verbinden-Seite zeigen stattdessen **Zugang erzeugen**: Token und Schlüssel erscheinen einmal und werden in die Erweiterung eingetragen.

Jederzeit möglich: **ausschalten** (der Zugang ruht, es gehen keine Ereignisse raus), **Test senden**, **Trennen** (Zugang wird widerrufen, die Erweiterung bleibt installiert) und **Entfernen**. Lädst du ein Manifest mit derselben `id` noch einmal hoch, wird die Erweiterung aktualisiert; neue Rechte sind in der Vorschau markiert.

### Was Erweiterungen nie dürfen

- dein Passwort, deine Sitzungen, deine API-Tokens oder andere Erweiterungen sehen oder ändern
- Listen, Kochbücher oder Rezepte mit anderen teilen, Mitglieder einladen oder entfernen, Gast-Links anlegen
- den Datenexport abrufen, den Admin-Bereich benutzen, den MCP-Zugang benutzen
- Workers AI (Kassenbon, KI-Wochenplan) auf deine Kosten benutzen

Admins können Erweiterungen für die ganze Instanz abschalten: **Verwaltung → Instanz → Erweiterungen erlauben**. Dann gelten keine Erweiterungs-Tokens mehr, und es gehen keine Ereignisse raus.

### Datenschutz

Eine Erweiterung bekommt die Daten, die ihre Rechte erlauben, und schickt sie an ihren eigenen Server. Installiere nur Erweiterungen, deren Betreiber du vertraust. Wer eine Kiepe-Instanz für andere betreibt, sollte das in der Datenschutzerklärung erwähnen (Vorlage: `docs/datenschutz-vorlage.md`).

## Eine Erweiterung schreiben

Eine Erweiterung besteht aus bis zu vier Bausteinen. Nur das Manifest ist Pflicht.

| Baustein | Wofür | Im Manifest |
|---|---|---|
| Manifest | Name, Version, Rechte | Pflicht |
| Zugang (Token) | Die REST-API von Kiepe mit den erlaubten Rechten benutzen | `permissions` |
| Webhooks | Kiepe meldet Änderungen sofort an deinen Server | `webhook` |
| Verbinden | Der Zugang kommt ohne Abtippen bei deinem Server an | `connect` |
| Links | Knöpfe in Kiepe, die zu deiner App führen | `links` |

### Das Manifest

Eine JSON-Datei, höchstens 64 KB. Beispiel:

```json
{
  "kiepe": 1,
  "id": "mein-wochenplan",
  "name": "Mein Wochenplan",
  "version": "1.0.0",
  "description": "Hält den Essensplan in Kiepe und im Wochenplan gleich.",
  "author": "Ruwen",
  "homepage": "https://wochenplan.beispiel.de",
  "icon": "🗓️",
  "permissions": ["recipes:read", "mealplan:read", "mealplan:write"],
  "webhook": {
    "url": "https://wochenplan.beispiel.de/api/kiepe",
    "events": ["mealplan.created", "mealplan.updated", "mealplan.deleted"]
  },
  "connect": { "url": "https://wochenplan.beispiel.de/kiepe-verbinden" },
  "links": [
    { "place": "mealplan", "label": "Im Wochenplan öffnen", "url": "https://wochenplan.beispiel.de/#{week}" },
    { "place": "recipe", "label": "In den Wochenplan", "url": "https://wochenplan.beispiel.de/rezept?id={recipe.id}" }
  ]
}
```

| Feld | Pflicht | Bedeutung |
|---|---|---|
| `kiepe` | ja | Version des Manifest-Formats, immer `1` |
| `id` | ja | Eindeutiger Name, 2–49 Zeichen: `a`–`z`, `0`–`9`, `-`. Gleiche `id` = Aktualisierung |
| `name` | ja | Anzeigename, höchstens 60 Zeichen |
| `version` | ja | Freier Text, z. B. `1.2.0` |
| `description` | nein | Höchstens 500 Zeichen |
| `author` | nein | Höchstens 80 Zeichen |
| `homepage` | nein | https-Adresse |
| `icon` | nein | Ein Emoji oder kurzer Text (höchstens 8 Zeichen) |
| `permissions` | nein | Liste der Rechte (siehe unten), Standard: keine |
| `webhook.url` | nein | https-Adresse, an die Kiepe Ereignisse schickt |
| `webhook.events` | mit `webhook` | Welche Ereignisse (siehe unten), 1–20 |
| `connect.url` | nein | https-Seite, die den Verbinden-Code annimmt |
| `links` | nein | Bis zu 20 Links mit `place`, `label` (höchstens 40 Zeichen) und `url` |

Kiepe prüft das Manifest beim Hochladen und nennt den ersten Fehler, z. B. „Ereignis „mealplan.created“ braucht das Recht „mealplan:read““. Adressen von Webhook und Verbinden müssen öffentlich erreichbar sein (keine privaten Netze, kein localhost).

### Rechte

Lesen heißt: `GET`-Anfragen. Schreiben heißt: `POST`, `PUT`, `PATCH`, `DELETE`.

| Recht | Erlaubt | Endpunkte |
|---|---|---|
| `profile:read` | Name und Sprache lesen | `GET /api/me` |
| `recipes:read` | Rezepte, Kochbücher, Ordner lesen | `GET /api/recipes…`, `/api/cookbooks…`, `/api/recipe-folders…` |
| `recipes:write` | Rezepte anlegen, ändern, löschen, importieren | `POST/PATCH/DELETE` auf denselben Pfaden |
| `mealplan:read` | Essensplan lesen | `GET /api/mealplan` |
| `mealplan:write` | Mahlzeiten planen, verschieben, entfernen | `POST/PATCH/DELETE /api/mealplan…` |
| `lists:read` | Listen und Artikel lesen | `GET /api/lists…`, `/api/catalog…` |
| `lists:write` | Artikel hinzufügen, abhaken, ändern, löschen | `POST/PATCH/DELETE /api/lists…`, `POST /api/add` |

Zutaten auf eine Liste setzen (`/api/recipes/{id}/to-list`, `/api/mealplan/to-list`) braucht zusätzlich `lists:write`. Alles andere beantwortet Kiepe einem Erweiterungs-Token mit `403` und dem Code `extension_permission`. Frag nur die Rechte an, die du wirklich brauchst: Die Nutzerin sieht sie vor dem Installieren.

Unabhängig von den Rechten sieht eine Erweiterung nur, was die Person selbst sehen darf (eigene und gemeinsame Listen und Kochbücher).

### Verbinden

So kommt der Zugang zu deinem Server, ohne dass jemand ein Token abtippt:

1. Die Person tippt in Kiepe auf **Verbinden**.
2. Kiepe öffnet `connect.url` mit vier Parametern: `kiepe` (Adresse der Instanz), `code` (einmalig, 10 Minuten gültig, beginnt mit `kpc_`), `extension` (deine `id`) und `return` (wohin du danach zurückschicken kannst).
3. Deine Seite prüft, wer angemeldet ist (dein eigenes Login), und schickt den Code von deinem **Server** an Kiepe:

```http
POST {kiepe}/api/extensions/exchange
Content-Type: application/json

{ "code": "kpc_…", "extension": "mein-wochenplan" }
```

4. Kiepe antwortet einmalig mit dem Zugang:

```json
{
  "token": "kp_…",
  "secret": "kps_…",
  "kiepe": "https://einkauf.beispiel.de",
  "extension": { "id": "mein-wochenplan", "version": "1.0.0" },
  "permissions": ["recipes:read", "mealplan:read", "mealplan:write"],
  "events": ["mealplan.created", "mealplan.updated", "mealplan.deleted"],
  "user": { "id": "…", "name": null }
}
```

5. Speichere `token` und `secret` auf deinem Server (nie im Browser) und schick die Person zu `return`.

`token` ist ein normales Kiepe-Token für den Header `Authorization: Bearer kp_…`, aber nur mit den Rechten aus deinem Manifest. `secret` ist der Schlüssel, mit dem Kiepe die Webhooks unterschreibt. Jedes neue Verbinden ersetzt beide; die alten gelten sofort nicht mehr. `user.name` ist nur mit `profile:read` gefüllt.

Wichtig: Prüfe auf deiner Verbinden-Seite, dass die Person bei dir angemeldet ist, bevor du den Code tauschst. Sonst könnte jemand fremdes seine Kiepe mit deinem Konto verbinden.

### Ohne eigenen Server-Login

Hat deine Erweiterung keine Verbinden-Seite (z. B. ein Skript auf dem eigenen Rechner), lass `connect` weg. In Kiepe erscheint dann **Zugang erzeugen**: Token und Schlüssel werden einmal angezeigt und von Hand in dein Programm eingetragen.

### Die API benutzen

Alle Anfragen mit dem Header `Authorization: Bearer kp_…`. Die vollständige Liste steht unter `/api/openapi.json` deiner Instanz. Für Erweiterungen besonders nützlich:

| Anfrage | Wofür |
|---|---|
| `GET /api/extensions/self` | Wer bin ich: Rechte, Ereignisse, Adresse der Instanz |
| `GET /api/recipes/search?q=linsen&limit=20` | Rezepte suchen (kurz: `id`, `title`, `image`, `minutes`, `servings`, `tags`) |
| `GET /api/recipes/{id}` | Ein Rezept vollständig |
| `GET /api/recipes/{id}/image` | Titelbild des Rezepts |
| `GET /api/mealplan?from=2026-12-07&to=2026-12-13` | Essensplan eines Zeitraums |
| `POST /api/mealplan` | Mahlzeit planen: `{ "day": "2026-12-08", "recipeId": "…" }` oder `{ "day": "…", "title": "Reste" }`, optional `slot` (`breakfast`, `lunch`, `dinner`, `snack`), `servings`, `note` |
| `PATCH /api/mealplan/{id}` | Verschieben oder ändern: `day`, `slot`, `servings`, `note`, `title` |
| `DELETE /api/mealplan/{id}` | Mahlzeit entfernen |
| `POST /api/add` | Artikel per Text auf eine Liste: `{ "list": "Einkauf", "text": "2 kg Äpfel, Milch" }` |

Fehler kommen als JSON: `{ "error": "code", "message": "Text für Menschen" }`. Typische Codes: `invalid_token` (401, Token widerrufen oder Erweiterung ausgeschaltet), `extension_permission` (403), `not_found` (404), `validation` (400), `rate_limited` (429), `saver_mode` (503, die Instanz spart gerade Datenbank-Kontingent; später noch einmal versuchen).

### Webhooks

Kiepe schickt für jedes abonnierte Ereignis eine `POST`-Anfrage an `webhook.url`:

```http
POST /api/kiepe HTTP/1.1
Content-Type: application/json
User-Agent: Kiepe-Webhook/1
X-Kiepe-Event: mealplan.created
X-Kiepe-Delivery: 7f3K…
X-Kiepe-Timestamp: 1796293200
X-Kiepe-Signature: sha256=5d1c…

{
  "id": "7f3K…",
  "type": "mealplan.created",
  "createdAt": "2026-12-03T17:40:00.000Z",
  "extension": "mein-wochenplan",
  "user": { "id": "…" },
  "kiepe": "https://einkauf.beispiel.de",
  "data": { "id": "…", "day": "2026-12-08", "slot": "dinner", "recipeId": "…", "title": "Linsen-Dal", "servings": 2, "note": "", "cookbookId": "…" }
}
```

| Ereignis | Recht | `data` |
|---|---|---|
| `mealplan.created` | `mealplan:read` | Eintrag: `id`, `day`, `slot`, `recipeId`, `title`, `servings`, `note`, `cookbookId` |
| `mealplan.updated` | `mealplan:read` | Eintrag nach der Änderung, dazu `before` (vorher) und `changed` (geänderte Felder) |
| `mealplan.deleted` | `mealplan:read` | Eintrag, wie er war |
| `recipe.created` | `recipes:read` | `id`, `title`, `cookbookId` |
| `recipe.updated` | `recipes:read` | `id`, `title`, `cookbookId`, `before.title` |
| `recipe.deleted` | `recipes:read` | `id`, `title`, `cookbookId` |
| `list.items_added` | `lists:read` | `listId`, `names` |
| `list.item_checked` | `lists:read` | `listId`, `name` |
| `list.item_unchecked` | `lists:read` | `listId`, `name` |
| `ping` | – | `message` (Knopf „Test senden“) |
| `extension.disconnected` | – | leer: Zugang wurde getrennt oder die Erweiterung entfernt, Token und Schlüssel löschen |

`ping` und `extension.disconnected` kommen immer, du musst sie nicht abonnieren. Ereignisse aus gemeinsamen Kochbüchern und Listen bekommst du auch, wenn eine andere Person die Änderung gemacht hat.

**Kein Echo:** Änderungen, die deine Erweiterung selbst mit ihrem Token macht, meldet Kiepe ihr nicht zurück. Andere Erweiterungen bekommen sie schon.

**Antworten:** Antworte mit einem Status 2xx innerhalb von 8 Sekunden. Bei Netzfehler oder 5xx versucht Kiepe es nach 1,5 Sekunden ein zweites Mal, danach nicht mehr. Webhooks sind also ein schneller Hinweis, keine Garantie: Gleiche im Zweifel mit der API ab (z. B. beim Öffnen deiner App den Essensplan der Woche holen). Weiterleitungen (3xx) folgt Kiepe nicht. Die Einstellungen zeigen Zeit und Ergebnis der letzten Zustellung.

**Signatur prüfen:** `X-Kiepe-Signature` ist `sha256=` und dann HMAC-SHA256 mit dem `secret` über `Zeitstempel + "." + Rohtext der Anfrage`, als Hex. Prüfe sie immer, und lehne Anfragen ab, deren Zeitstempel mehr als 5 Minuten alt ist. Beispiel für Node:

```js
const crypto = require("crypto");

function kiepeSignatureOk(rawBody, headers, secret) {
  const ts = headers["x-kiepe-timestamp"] || "";
  const sig = headers["x-kiepe-signature"] || "";
  if (Math.abs(Date.now() / 1000 - Number(ts)) > 300) return false;
  const expected = "sha256=" + crypto.createHmac("sha256", secret).update(ts + "." + rawBody).digest("hex");
  return sig.length === expected.length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
}
```

Wichtig ist der **Rohtext** der Anfrage, so wie er ankommt, nicht ein neu erzeugtes JSON.

### Links in der App

Links erscheinen als Knöpfe an drei Orten und öffnen sich in einem neuen Tab. Platzhalter in geschweiften Klammern werden URL-kodiert eingesetzt.

| `place` | Wo | Platzhalter |
|---|---|---|
| `recipe` | Rezeptseite, Menü „Mehr“ | `{kiepe}`, `{recipe.id}`, `{recipe.title}` |
| `mealplan` | Essensplan, Menü der Woche | `{kiepe}`, `{week}` (Montag, JJJJ-MM-TT), `{from}`, `{to}` |
| `settings` | Karte der Erweiterung in den Einstellungen | `{kiepe}` |

Erlaubt sind https-Adressen (für die Entwicklung auch `http://localhost`).

### Grenzen

- höchstens 25 Erweiterungen pro Konto, Manifest höchstens 64 KB
- Webhook-Antwort innerhalb von 8 Sekunden, ein zweiter Versuch
- Verbinden-Code 10 Minuten gültig und nur einmal verwendbar
- die üblichen Grenzen der API (z. B. Rezept-Import pro Stunde) gelten auch für Erweiterungen

### Checkliste vor dem Veröffentlichen

- Nur die Rechte, die du brauchst
- Signatur und Zeitstempel jedes Webhooks prüfen
- Token und Schlüssel nur auf dem Server speichern, nie im Browser oder im Quelltext
- Auf `extension.disconnected` und `401 invalid_token` mit Aufräumen reagieren
- Webhooks schnell beantworten, lange Arbeit danach erledigen
- Nicht auf Webhooks allein verlassen: regelmäßig oder beim Öffnen abgleichen
- Das Manifest unter einer festen Adresse anbieten, dann lässt es sich in Kiepe mit einem Tipp aktualisieren

### Kleines vollständiges Beispiel

Ein Node-Server ohne Pakete, der jede neue Mahlzeit protokolliert. Manifest:

```json
{
  "kiepe": 1,
  "id": "essens-log",
  "name": "Essens-Log",
  "version": "1.0.0",
  "permissions": ["mealplan:read"],
  "webhook": { "url": "https://log.beispiel.de/kiepe", "events": ["mealplan.created"] }
}
```

Server (Token und Schlüssel über „Zugang erzeugen“ als Umgebungsvariablen `KIEPE_SECRET`):

```js
const http = require("http");
const crypto = require("crypto");
const SECRET = process.env.KIEPE_SECRET;

http.createServer((req, res) => {
  let raw = "";
  req.on("data", (c) => (raw += c));
  req.on("end", () => {
    const ts = req.headers["x-kiepe-timestamp"] || "";
    const want = "sha256=" + crypto.createHmac("sha256", SECRET).update(ts + "." + raw).digest("hex");
    const got = req.headers["x-kiepe-signature"] || "";
    if (got.length !== want.length || !crypto.timingSafeEqual(Buffer.from(got), Buffer.from(want)) || Math.abs(Date.now() / 1000 - ts) > 300) {
      res.writeHead(401).end();
      return;
    }
    const ev = JSON.parse(raw);
    if (ev.type === "mealplan.created") console.log(ev.data.day, ev.data.title);
    res.writeHead(204).end();
  });
}).listen(3000);
```

## Wie es in Kiepe umgesetzt ist

Für alle, die an Kiepe selbst arbeiten:

- Manifest-Prüfung, Rechte, Ereignisse und Zustellung: `worker/extensions.ts`
- Endpunkte zum Verwalten und Verbinden: `worker/routes/extensions.ts`
- Gemeinsame Konstanten (Rechte, Ereignisse, Link-Orte): `shared/extensions.ts`
- Tabelle `extensions` und Spalte `api_tokens.extension_id`: `migrations/0016_erweiterungen.sql`
- Oberfläche: `web/src/views/Extensions.tsx`, Links in Rezeptseite und Essensplan
- Ereignisse werden an den Stellen ausgelöst, an denen sich Daten ändern (`recipebook.ts`, Essensplan-Routen, `logActivity` in `lists.ts`). Ein neues Ereignis: in `EXT_EVENTS` eintragen, `emit()` aufrufen, diese Doku ergänzen.
- Tests: `tests/worker/extensions.test.ts`
