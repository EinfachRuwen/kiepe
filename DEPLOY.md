# Kiepe installieren (Cloudflare)

Kiepe läuft komplett in deinem eigenen Cloudflare-Konto: ein Worker liefert App und API aus, die Daten liegen in einer
D1-Datenbank, die Echtzeit-Synchronisierung läuft über Durable Objects. Für eine Familie oder WG reicht der kostenlose
Workers-Tarif.

---

## Das musst du anpassen (Checkliste)

**Vor dem Hochladen bzw. direkt danach im Repo:**

1. **Repo-Adresse im Deploy-Knopf eintragen**: In `README.md` (Zeile 3) `https://github.com/DEIN-NAME/kiepe` durch die
   Adresse deines Repos ersetzen, z. B. `https://github.com/ruwen/kiepe`. Gleiches in `package.json` unter `repository.url`.
2. **Repo öffentlich machen** (der Deploy-Knopf braucht ein öffentliches GitHub-Repo). Alternativ ohne Knopf per
   `npx wrangler deploy` installieren (Weg B), dann darf das Repo privat bleiben.
3. *(optional)* Worker-Namen ändern: `wrangler.jsonc` → `"name": "kiepe"`. Bestimmt die Adresse `kiepe.<dein-subdomain>.workers.dev`.

**Beim Deployen bzw. danach in Cloudflare:**

4. **`RESEND_API_KEY`** (Secret, optional): API-Schlüssel von resend.com, damit Einladungen, Passwort-Links und
   Tagesüberblicke per E-Mail rausgehen. Ohne E-Mail einfach `none` eintragen – Einladungslinks zeigt Kiepe dann zum Kopieren an.
5. **`EMAIL_FROM`** (Variable, optional): Absender, z. B. `Kiepe <kiepe@deine-domain.de>`. Die Domain muss bei Resend
   verifiziert sein. Lässt sich auch später im Admin-Bereich (Verwaltung → E-Mail) setzen.
6. **`PUBLIC_URL`** (Variable, empfohlen sobald die Adresse feststeht): z. B. `https://einkauf.deine-domain.de`. Wird für Links
   im täglichen E-Mail-Überblick gebraucht (der läuft ohne Browser-Anfrage und kennt die Adresse sonst nicht).
7. **Account-ID** – nur beim Weg B mit mehreren Cloudflare-Konten: `"account_id": "…"` in `wrangler.jsonc` ergänzen
   oder `CLOUDFLARE_ACCOUNT_ID` setzen. Beim Deploy-Knopf nicht nötig.
8. **`database_id`** – nur beim Weg B, falls Wrangler die Datenbank nicht selbst anlegt: siehe Schritt B3.
9. *(optional)* **`VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY`** für Web Push. Nicht nötig: Kiepe erzeugt beim ersten Start
   eigene Schlüssel und speichert sie in der Datenbank. Nur setzen, wenn du vorhandene Schlüssel weiterverwenden willst.
10. **Sofort nach dem ersten Deploy die Adresse öffnen und das erste Konto anlegen.** Wer zuerst kommt, wird Admin.

---

## Code auf GitHub hochladen

Das Archiv ist so gepackt, dass sein Inhalt direkt die oberste Ebene des Repos bildet (`package.json`, `wrangler.jsonc`
usw. liegen ganz oben).

**Achtung beim Hochladen im Browser:** GitHub nimmt pro Upload höchstens 100 Dateien an. Kiepe hat knapp 100 Dateien,
und Ordner, die mit einem Punkt beginnen (`.github`, `.gitignore`, `.dev.vars.example`), werden vom Mac-Finder bzw.
Windows-Explorer oft nicht mit ausgewählt. Am zuverlässigsten:

**Variante 1 – GitHub Desktop (ohne Kommandozeile)**
1. GitHub Desktop installieren und anmelden.
2. *File → New repository…*, Name `kiepe`, Speicherort wählen, *Create repository*.
3. Den Inhalt des ZIP-Archivs in diesen neuen Ordner entpacken (inklusive der Punkt-Dateien).
4. In GitHub Desktop Commit-Nachricht eintragen, *Commit to main*, dann *Publish repository*
   (Haken bei „Keep this code private“ entfernen, wenn du den Deploy-Knopf nutzen willst).

**Variante 2 – Kommandozeile**
```bash
mkdir kiepe && cd kiepe
unzip ../kiepe.zip
git init -b main
git add -A
git commit -m "Kiepe"
git remote add origin https://github.com/DEIN-NAME/kiepe.git
git push -u origin main
```

**Variante 3 – Browser-Upload**: Repo anlegen, *Add file → Upload files*, zuerst alle sichtbaren Dateien und Ordner
hineinziehen, danach in einem zweiten Upload `.gitignore`, `.dev.vars.example` und den Ordner `.github` (im Finder
mit ⌘⇧. versteckte Dateien einblenden). Bei mehr als 100 Dateien in zwei Durchgängen hochladen.

---

## Weg A: Deploy-Knopf (empfohlen)

1. Im `README.md` die Repo-Adresse eintragen (siehe Checkliste Punkt 1) und committen.
2. Auf GitHub im README auf **Deploy to Cloudflare** klicken.
3. Bei Cloudflare anmelden (kostenloses Konto genügt).
4. Im Formular:
   - Git-Konto verbinden und Repo-Namen bestätigen (Cloudflare legt eine Kopie in deinem GitHub an und baut bei jedem Push neu).
   - **D1-Datenbank** `kiepe-db` und **Durable Object** `LIST_HUB` werden automatisch angelegt – nichts tun.
   - **RESEND_API_KEY**: Schlüssel eintragen oder `none`.
   - **EMAIL_FROM**: Absender oder leer lassen.
5. *Create and deploy* – der Build dauert 1–3 Minuten. Er führt `npm run build`, `wrangler deploy` und die
   Datenbank-Migrationen aus. Falls die Migration nicht läuft, legt Kiepe die Tabellen beim ersten Aufruf selbst an.
6. Die angezeigte Adresse (`https://kiepe.<subdomain>.workers.dev`) öffnen → **Kiepe einrichten**: Name der Instanz,
   dein Name, E-Mail, Passwort. Dieses Konto ist Admin. Die offene Registrierung ist **aus**; andere kommen nur per Einladung dazu.

## Weg B: Kommandozeile (`npx wrangler deploy`)

Voraussetzung: Node.js 20 oder neuer.

```bash
# B1: Abhängigkeiten
npm install

# B2: bei Cloudflare anmelden (öffnet den Browser)
npx wrangler login

# B3: Datenbank anlegen – nur nötig, wenn "wrangler deploy" meldet, dass database_id fehlt
npx wrangler d1 create kiepe-db
#   → die ausgegebene "database_id" in wrangler.jsonc unter d1_databases eintragen

# B4: bauen, deployen, Tabellen anlegen
npm run deploy

# B5: Secrets setzen (optional)
npx wrangler secret put RESEND_API_KEY
```
Danach die ausgegebene Adresse öffnen und wie in A6 das erste Konto anlegen.

Variablen wie `EMAIL_FROM` oder `PUBLIC_URL` trägst du in `wrangler.jsonc` unter `"vars"` ein (und deployst erneut) oder im
Cloudflare-Dashboard unter *Workers & Pages → kiepe → Settings → Variables and Secrets*.

---

## E-Mail einrichten (Resend)

1. Konto bei https://resend.com anlegen, unter *Domains* deine Domain hinzufügen und die DNS-Einträge setzen
   (liegt die Domain bei Cloudflare, geht das mit einem Klick).
2. Unter *API Keys* einen Schlüssel mit „Sending access“ erzeugen.
3. In Cloudflare: *Workers & Pages → kiepe → Settings → Variables and Secrets → Add* → Typ **Secret**,
   Name `RESEND_API_KEY`, Wert einfügen, speichern. (Oder `npx wrangler secret put RESEND_API_KEY`.)
4. In Kiepe: *Verwaltung → E-Mail* → Absender eintragen (z. B. `Kiepe <kiepe@deine-domain.de>`) → **Test-E-Mail senden**.

Alternativen (ebenfalls unter *Verwaltung → E-Mail* wählbar):
- **Webhook / SMTP-Relay**: Kiepe schickt `POST` mit JSON `{from, to, subject, html, text}` an eine URL deiner Wahl.
- **Cloudflare Email Routing**: in `wrangler.jsonc` den Block `"send_email": [{ "name": "EMAIL" }]` einkommentieren.
  Cloudflare stellt so nur an *verifizierte* Empfängeradressen zu – gut für eine Familie, nicht für fremde Einladungen.

Ohne E-Mail funktioniert alles weiter: Einladungs- und Passwort-Links werden im Admin-Bereich zum Kopieren angezeigt.

## Push-Benachrichtigungen

Nichts einzurichten. Jede Person schaltet Push unter *Einstellungen → Benachrichtigungen* für ihr Gerät ein.
Auf dem iPhone muss Kiepe dafür vorher über *Teilen → Zum Home-Bildschirm* installiert sein (iOS 16.4+).

## Eigene Domain

1. Die Domain muss im selben Cloudflare-Konto verwaltet werden.
2. *Workers & Pages → kiepe → Settings → Domains & Routes → Add → Custom domain*, z. B. `einkauf.deine-domain.de`.
3. Variable `PUBLIC_URL` auf `https://einkauf.deine-domain.de` setzen (für Links in Tages-E-Mails).
4. Optional die `workers.dev`-Adresse unter *Domains & Routes* deaktivieren.

## Fotos in R2 (optional)

Standardmäßig landen Artikelfotos verkleinert in D1 (max. 1,5 MB pro Foto). Für viele Fotos: R2 im Cloudflare-Dashboard
aktivieren, Bucket `kiepe-photos` anlegen und in `wrangler.jsonc` den Block `"r2_buckets"` einkommentieren, dann neu deployen.

## Updates

Weg A: Änderungen ins (von Cloudflare angelegte) Repo pushen – Cloudflare baut und deployt automatisch.
Weg B: `git pull && npm install && npm run deploy`. Neue Migrationen im Ordner `migrations/` werden dabei angewendet.

## Sicherung

```bash
npx wrangler d1 export kiepe-db --remote --output=kiepe-backup.sql
```
Jede Person kann außerdem unter *Einstellungen → Deine Daten* ihre Daten als JSON exportieren und wieder importieren.

## Fehlersuche

- **„Diese Instanz ist bereits eingerichtet“** beim ersten Öffnen: Jemand war schneller. Datenbank leeren
  (`npx wrangler d1 execute kiepe-db --remote --command "DELETE FROM users"`) und erneut einrichten.
- **Keine E-Mails**: *Verwaltung → E-Mail → Test-E-Mail senden* zeigt den Fehler (z. B. Domain bei Resend nicht verifiziert).
- **Logs**: *Workers & Pages → kiepe → Logs* (Observability ist eingeschaltet) oder `npx wrangler tail`.
