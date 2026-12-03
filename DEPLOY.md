# Kiepe installieren (Cloudflare)

Kiepe läuft komplett in deinem eigenen Cloudflare-Konto: ein Worker liefert App und API aus, die Daten liegen in einer
D1-Datenbank, die Echtzeit-Synchronisierung läuft über Durable Objects. Für eine Familie oder WG reicht der kostenlose
Workers-Tarif.

---

## Das musst du anpassen (Checkliste)

**Im Repo (nur wenn du eine eigene Kopie als Vorlage veröffentlichst):**

1. **Repo-Adresse im Deploy-Knopf**: Das Original-Repo ist `https://github.com/EinfachRuwen/kiepe` und im
   `README.md` (Zeile 3) sowie in `package.json` (`repository.url`) bereits eingetragen. Nur wer einen eigenen Fork als
   Vorlage anbieten will, ersetzt dort `EinfachRuwen` durch den eigenen GitHub-Namen.
2. **Repo öffentlich halten** (der Deploy-Knopf braucht ein öffentliches GitHub-Repo). Alternativ ohne Knopf per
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
git remote add origin https://github.com/DEIN-GITHUB-NAME/kiepe.git   # dein eigenes, neues Repo
git push -u origin main
```

**Variante 3 – Browser-Upload**: Repo anlegen, *Add file → Upload files*, zuerst alle sichtbaren Dateien und Ordner
hineinziehen, danach in einem zweiten Upload `.gitignore`, `.dev.vars.example` und den Ordner `.github` (im Finder
mit ⌘⇧. versteckte Dateien einblenden). Bei mehr als 100 Dateien in zwei Durchgängen hochladen.

---

## Weg A: Deploy-Knopf (empfohlen)

1. Auf https://github.com/EinfachRuwen/kiepe im README auf **Deploy to Cloudflare** klicken.
2. (Nur bei einem eigenen Fork als Vorlage: vorher die Repo-Adresse eintragen, siehe Checkliste Punkt 1.)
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
3. Am einfachsten: in Kiepe unter *Verwaltung → E-Mail → Resend-API-Schlüssel* einfügen und speichern. Der Schlüssel
   wird danach nie wieder angezeigt (nur die letzten vier Zeichen) und hat Vorrang vor einem Secret.
   Alternativ in Cloudflare: *Workers & Pages → kiepe → Settings → Variables and Secrets → Add* → Typ **Secret**,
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

## KI-Funktionen (Workers AI)

Rezepte aus Fotos und PDFs, Nährwerte schätzen und Übersetzen laufen über Cloudflare Workers AI (Block `"ai"` in `wrangler.jsonc`, ist eingeschaltet).
Workers AI hat ein **tägliches Freikontingent** (derzeit 10.000 „Neurons“ pro Tag, auch im kostenlosen Plan); ein Foto-Scan verbraucht davon nur einen kleinen Teil.
Darüber hinaus wird nur im bezahlten Workers-Plan nach Verbrauch abgerechnet. Wer keine KI möchte, entfernt den Block `"ai"` – die Funktionen werden dann ausgeblendet.

**KI-Bilder** (Rezeptfotos, Artikelfotos, Icons) nutzen `flux-1-schnell`, ein Bild kostet etwa 73 Neurons (samt kurzer Bildbeschreibung).
Kiepe zählt jeden KI-Aufruf mit und regelt die Bilder unter **Verwaltung → KI** selbst:
- **Automatisch** (Standard): Die Instanz bleibt unter 80 % des Freikontingents, Bilder bekommen davon einen einstellbaren Anteil (Standard 50 %, etwa 68 Bilder am Tag für alle). Den teilt Kiepe fair auf die Leute auf, die in den letzten 7 Tagen Bilder erstellt haben, und hält für sie frei, was sie üblicherweise brauchen. Höchstens 50 Bilder pro Person und Tag.
- **Fest**: gleiche Zahl pro Person und Tag. **Ohne Limit**: keine Grenzen.
- Admins sind standardmäßig ausgenommen. „Freikontingent überschreiten“ nur mit Workers Paid einschalten.
Anderes Modell: Variable `AI_MODEL` setzen (Standard `@cf/meta/llama-4-scout-17b-16e-instruct`, kann Bilder lesen).

## Fotos in R2 (optional)

Standardmäßig landen Artikelfotos und Rezeptbilder verkleinert in D1 (Artikelfotos max. 1,5 MB, Rezeptbilder werden im Browser auf etwa 100–300 KB verkleinert; 200 Rezepte mit Foto belegen rund 40 MB). Wer große Sammlungen importiert, sollte R2 nutzen. Für viele Fotos: R2 im Cloudflare-Dashboard
aktivieren, Bucket `kiepe-photos` anlegen und in `wrangler.jsonc` den Block `"r2_buckets"` einkommentieren, dann neu deployen.

## Kiepe aktualisieren

Welche Version läuft, siehst du unter *Verwaltung → Übersicht → Version & Updates*. Kiepe vergleicht sie (gecacht,
höchstens alle 6 Stunden) mit dem Original-Repo [EinfachRuwen/kiepe](https://github.com/EinfachRuwen/kiepe) und zeigt
„Update verfügbar“, wenn es dort eine neuere Version gibt. Datenbank-Änderungen (Ordner `migrations/`) zieht Kiepe nach
einem Update beim ersten Aufruf selbst nach – auch wenn der Migrationsschritt im Build nicht lief.

### a) Du hast Kiepe über den Deploy-Knopf installiert (Kopie in deinem GitHub)

Der Deploy-Knopf legt eine **Kopie** an, keinen Fork: Es gibt keinen „Sync fork“-Knopf, die Kopie hat keine gemeinsame
Git-Historie mit dem Original, und Ordner unter `.github/workflows/` werden beim Kopieren nicht mit übernommen.
Cloudflare baut bei **jedem Push** auf `main` deiner Kopie neu. Ein Update heißt also: Stand des Originals in deine
Kopie holen und pushen.

**Einmalig einrichten: automatischer Abgleich per GitHub Actions**

1. In deiner Kopie auf GitHub *Add file → Create new file*, Name `.github/workflows/upstream-sync.yml`, Inhalt aus
   [upstream-sync.yml im Original](https://github.com/EinfachRuwen/kiepe/blob/main/.github/workflows/upstream-sync.yml)
   einfügen, *Commit changes*. Genauso `.github/workflows/ci.yml` aus dem Original anlegen (sonst scheitert der erste
   Abgleich, weil das Standard-Token von Actions keine neuen Workflow-Dateien pushen darf – siehe unten).
2. *Actions* öffnen. Falls GitHub fragt, Workflows mit **„I understand my workflows, go ahead and enable them“**
   aktivieren. Prüfe unter *Settings → Actions → General*, dass Actions erlaubt sind und unter *Workflow permissions*
   nichts das Schreiben verbietet (der Workflow fordert selbst `contents: write` und `issues: write` an).
3. **Erstübernahme** (nur einmal nötig, weil die Kopie keine gemeinsame Historie hat): *Actions → Kiepe aktualisieren →
   Run workflow*, Haken bei **Erstübernahme** setzen, *Run workflow*. Dabei gewinnt bei Abweichungen der Stand des
   Originals, **deine `wrangler.jsonc` (Worker-Name, Datenbank-ID) bleibt unverändert**. Hast du selbst Dateien
   geändert, sichere sie vorher oder nimm den Weg per git (unten).
4. Danach läuft der Abgleich **täglich um 04:23 UTC** von selbst (Fast-Forward oder Merge). Manuell jederzeit:
   *Actions → Kiepe aktualisieren → Run workflow* (ohne Haken).

Gut zu wissen:
- **Konflikte** (du hast dieselben Stellen geändert wie das Original): Es wird nichts überschrieben. Der Workflow öffnet
  ein Issue „Kiepe-Update braucht Hilfe“ mit den betroffenen Dateien – dann per git (unten) lösen.
- **Workflow-Dateien**: Ändert ein Update Dateien unter `.github/workflows/`, darf das Standard-Token `GITHUB_TOKEN` das
  nicht pushen (GitHub-Regel). Der Workflow meldet das per Issue. Abhilfe: ein *Fine-grained Personal Access Token* nur
  für deine Kopie mit *Contents: Read and write* und *Workflows: Read and write* anlegen und als Actions-Secret
  `KIEPE_SYNC_TOKEN` speichern – der Workflow nimmt es dann automatisch.
- **Löst der Push den Cloudflare-Build aus?** Workers Builds hängt über die Cloudflare-GitHub-App an deinem Repo und
  reagiert auf Push-Ereignisse; GitHub unterdrückt bei Pushes mit `GITHUB_TOKEN` nur *weitere GitHub-Actions-Läufe*,
  nicht die Benachrichtigung an Apps. Nach unserem Verständnis startet der Build deshalb ganz normal. Das ist nicht
  für jede Konstellation getestet – kontrolliere nach dem ersten automatischen Update einmal unter *Workers & Pages →
  kiepe → Deployments*, ob ein neuer Build lief. Falls nicht: `KIEPE_SYNC_TOKEN` wie oben setzen (Pushes mit einem
  persönlichen Token sind ganz normale Pushes) oder unter *Settings → Builds* einen *Deploy Hook* nutzen.
- **Anderes Original**: Repository-Variablen `KIEPE_UPSTREAM_REPO` (z. B. `EinfachRuwen/kiepe`) und
  `KIEPE_UPSTREAM_BRANCH` (Standard `main`) unter *Settings → Secrets and variables → Actions → Variables*. Für die
  Update-Anzeige in der App heißen die Worker-Variablen `KIEPE_UPSTREAM` und `KIEPE_UPSTREAM_BRANCH`;
  `KIEPE_UPDATE_CHECK=off` schaltet die Prüfung ab.
- GitHub pausiert zeitgesteuerte Workflows in Repos, in denen 60 Tage lang nichts passiert ist. Dann unter *Actions*
  wieder aktivieren (oder einfach manuell starten).

**Manuell per Web-Oberfläche:** *Actions → Kiepe aktualisieren → Run workflow*.

**Manuell per git** (z. B. bei Konflikten):
```bash
git clone https://github.com/DEIN-GITHUB-NAME/DEINE-KOPIE.git && cd DEINE-KOPIE
git remote add upstream https://github.com/EinfachRuwen/kiepe.git
git fetch upstream
git merge upstream/main                # erstes Mal bei einer Deploy-Knopf-Kopie: --allow-unrelated-histories
#   Konflikte lösen; wrangler.jsonc dabei mit deinen Werten behalten (git checkout --ours wrangler.jsonc)
git commit                             # nur nötig, wenn es Konflikte gab
git push                               # Cloudflare baut und deployt automatisch
```

### a2) Weg B (Kommandozeile, eigener Checkout)

```bash
git pull https://github.com/EinfachRuwen/kiepe.git main
npm install
npm run deploy                         # baut, deployt und wendet neue Migrationen an
```

### b) Für den Maintainer (EinfachRuwen): neue Version veröffentlichen

Klone bekommen alles, was auf `main` von `EinfachRuwen/kiepe` landet – beim nächsten täglichen Abgleich.

1. Änderungen per Pull Request auf `main` mergen (CI läuft automatisch: typecheck, Tests, Build).
2. In `package.json` die Version hochzählen (`npm version minor --no-git-tag-version` oder von Hand, z. B. 1.1.0 → 1.2.0).
   Daran erkennen installierte Instanzen „Update verfügbar“. Auch ohne neue Versionsnummer melden sie neuere Commits.
3. *(optional)* GitHub-Release mit Tag `v1.2.0` und kurzen Release-Notes anlegen – die Verwaltung verlinkt das neueste
   Release. Die Home-Assistant-Integration (HACS) nutzt Releases ebenfalls als Versionen; dafür auch
   `custom_components/kiepe/manifest.json` → `version` anpassen.
4. Darauf achten, dass Updates für Klone konfliktarm bleiben:
   - **Datenbank** nur über neue Dateien `migrations/000N_….sql` ändern (nie alte ändern) und sie in
     `worker/schema.ts` eintragen, damit die Selbst-Migration sie kennt.
   - **`wrangler.jsonc` möglichst nicht ändern** – Klone behalten ihre eigene Fassung (Worker-Name, IDs). Neue Bindings
     oder Durable-Object-Migrationen in den Release-Notes deutlich erwähnen.
   - Änderungen an `.github/workflows/` brauchen in Klonen ein `KIEPE_SYNC_TOKEN` (siehe oben) – sparsam einsetzen.

## Sicherung

```bash
npx wrangler d1 export kiepe-db --remote --output=kiepe-backup.sql
```
Jede Person kann außerdem unter *Einstellungen → Deine Daten* ihre Daten als JSON exportieren und wieder importieren.

### Tägliche Sicherung nach R2 (automatisch)

Ist der R2-Bucket (Binding `PHOTOS`, siehe „Fotos in R2“) eingerichtet, schreibt der tägliche Cron eine Sicherung der ganzen Instanz nach `backups/JJJJ-MM-TT.json.gz` (gzip-JSON). Ohne R2 passiert nichts; die Sicherung ist dann nur über `wrangler d1 export` möglich.

- **Inhalt:** alle Tabellen außer Sitzungen, Rate-Limits, Idempotenz-Schlüssel, KI-Verbrauch, Fehlerübersicht und den D1-Zählern. Fotos werden nicht kopiert (sie liegen ohnehin in R2 unter `photos/…`); gesichert werden nur die Verweise darauf. Fotos, die noch als Base64 in D1 liegen (nicht nach R2 verschoben), sind **nicht** Teil der Sicherung: erst nach R2 verschieben (`docs/D1-LAST.md`) oder zusätzlich `wrangler d1 export` nutzen.
- **Aufbewahrung:** 14 tägliche Sicherungen und die 8 jüngsten Sonntage davor; ältere werden gelöscht. „Von Hand“-Sicherungen und Rückgängig-Punkte bleiben 14 Tage.
- **D1-Last:** Eine Sicherung liest jede Zeile einmal und schreibt nichts nach D1 (Abschätzung in `docs/D1-LAST.md`). Im kritischen Stand der Schutzschaltung (ab 95 %) entfällt sie für den Tag.
- **Verwalten:** *Verwaltung → Datenbank → Sicherungen*: Liste, „Jetzt sichern“ und „Wiederherstellen“. Vor dem Wiederherstellen zeigt Kiepe je Tabelle, was neu, geändert oder entfernt wird, und legt automatisch eine frische Sicherung („vor dem Wiederherstellen“) als Rückgängig-Punkt an. Wiederhergestellt wird je Tabelle in einer Transaktion; Sitzungen und Fotos bleiben unberührt, das Änderungsprotokoll wird nur ergänzt.
- **Datenschutz:** Die Sicherung enthält Passwort-Hashes, Token-Hashes und Einstellungen (auch einen im Admin-Bereich eingetragenen E-Mail-Schlüssel). Den Bucket nie öffentlich machen.
- **API:** `GET/POST /api/admin/backups`, `GET/POST /api/admin/backups/:name/restore` (Vorschau mit Token, dann Bestätigung mit demselben Token). Nur Admin-Sitzungen, keine API-Tokens.

## Fehlersuche

- **„Diese Instanz ist bereits eingerichtet“** beim ersten Öffnen: Jemand war schneller. Datenbank leeren
  (`npx wrangler d1 execute kiepe-db --remote --command "DELETE FROM users"`) und erneut einrichten.
- **Keine E-Mails**: *Verwaltung → E-Mail → Test-E-Mail senden* zeigt den Fehler (z. B. Domain bei Resend nicht verifiziert).
- **Logs**: *Workers & Pages → kiepe → Logs* (Observability ist eingeschaltet) oder `npx wrangler tail`.
- **Update kommt nicht an**: *Actions → Kiepe aktualisieren* – Log des letzten Laufs und ggf. das Issue
  „Kiepe-Update braucht Hilfe“ ansehen (siehe [Kiepe aktualisieren](#kiepe-aktualisieren)).
