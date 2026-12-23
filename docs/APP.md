# Die Kiepe-App für iPhone, iPad und Android

Die App ist ein vollständiger, nativer Client für deine eigene Kiepe. Sie kann alles, was die Weboberfläche kann, und dazu:

- **Unterwegs ohne Netz**: Listen, Rezepte und Plan liegen auf dem Gerät. Änderungen warten in einer Schlange und gehen der Reihe nach raus, sobald wieder Netz da ist.
- **Einkaufen auf dem Sperrbildschirm**: Beim Einkaufen zeigt eine Live-Aktivität (iPhone) bzw. eine dauerhafte Mitteilung (Android), was als Nächstes kommt, mit Knopf zum Abhaken.
- **Widgets** für Einkaufszettel und Abendessen, Schnellaktionen am App-Symbol, **Teilen-Menü** („An Kiepe“) für Links, Texte, Fotos, PDFs und Rezeptdateien.
- **Küchentimer**, die auch bei gesperrtem Handy läuten, Vorlesen und Sprachsteuerung im Kochmodus.
- **Erinnerung am Laden**: Kommst du an einem gemerkten Laden an, zeigt das Handy den Zettel. Der Ort bleibt auf dem Gerät.
- **Kamera** für Strichcodes, Kassenbons, Rezepte und den Anmelde-Code, **App-Sperre** mit Face ID bzw. Fingerabdruck.
- iPad und Mac (Apple-Chip): eigene breite Ansicht mit Seitenleiste.

## Voraussetzung: Kiepe aktualisieren

Die App meldet sich per OAuth an. Das kann Kiepe ab Version 1.2.0. Beim Aktualisieren muss auch die Datenbank mitkommen (Migration `0019_app_anmeldung.sql`), siehe [DEPLOY.md](../DEPLOY.md#kiepe-aktualisieren). Läuft noch eine ältere Version, sagt die App das beim Anmelden.

## Installieren

### iPhone und iPad (SideStore oder AltStore)

1. In SideStore unter **Sources** diese Quelle hinzufügen, dann kommen Updates von selbst:
   `https://github.com/EinfachRuwen/kiepe/releases/download/app/sidestore.json`
   Oder [Kiepe.ipa](https://github.com/EinfachRuwen/kiepe/releases/download/app/Kiepe.ipa) laden und mit SideStore öffnen.
2. Fragt SideStore nach den **App-Erweiterungen**: behalten. Das sind Widgets und Teilen-Menü. Mit kostenloser Apple-ID zählt Kiepe damit als drei App-IDs (von zehn pro Woche). Ohne die Erweiterungen funktioniert der Rest der App genauso.

Gut zu wissen: Mit SideStore gibt es keinen Push-Dienst von Apple. Die App holt Mitteilungen deshalb selbst ab, sofort beim Öffnen und im Hintergrund dann, wenn iOS es erlaubt. Timer und die Erinnerung am Laden sind davon nicht betroffen, sie laufen auf dem Gerät.

### Android

[Kiepe.apk](https://github.com/EinfachRuwen/kiepe/releases/download/app/Kiepe.apk) laden und öffnen, die Installation aus dieser Quelle einmal erlauben. Updates einfach darüber installieren.

### Mac

Auf Macs mit Apple-Chip läuft die iPad-App direkt: Projekt in Xcode öffnen (siehe unten), als Ziel **My Mac (Designed for iPad)** wählen, starten. Der Weg über Xcode ist noch nicht erprobt; getestet ist die App auf dem Mac bisher als umgewandelte Kopie.

## Anmelden

- **QR-Code** (am schnellsten): In Kiepe im Browser **Einstellungen → Integrationen → Kiepe-App → QR-Code zeigen**, in der App **QR-Code scannen**. Der Code gilt fünf Minuten und genau einmal.
- **Adresse eintippen**: Die App öffnet deine Kiepe im Browser, dort anmelden und **Erlauben** tippen. Das Passwort sieht die App nie.

Admins können dabei die **Verwaltung** freigeben. Ohne Häkchen kann die App alles außer verwalten. Nachträglich geht es, indem man einen neuen QR-Code mit Häkchen scannt.

Angemeldete Geräte stehen unter **Einstellungen → Integrationen** und lassen sich dort einzeln abmelden, zum Beispiel ein verlorenes Handy.

## So funktioniert die Anmeldung

OAuth 2.1, Authorization Code mit PKCE (S256), öffentlicher Client `kiepe-app`, Rücksprung nur auf `kiepe://oauth`.

| Adresse | Zweck |
| --- | --- |
| `GET /api/oauth/metadata` | Beschreibung nach RFC 8414 |
| `POST /api/oauth/authorize` | Zustimmung, nur mit angemeldetem Browser |
| `POST /api/oauth/connect` | Einmal-Code für den QR-Code, nur mit angemeldetem Browser |
| `POST /api/oauth/token` | Code einlösen, Zugang erneuern |
| `POST /api/oauth/revoke` | Abmelden |
| `GET /api/oauth/logins`, `DELETE /api/oauth/logins/:id` | Angemeldete Geräte |
| `GET /api/app/inbox?after=` | Mitteilungen abholen |

Zugänge laufen nach kurzer Zeit ab und werden still erneuert, der Erneuerungsschlüssel wechselt jedes Mal. Taucht ein alter wieder auf, wird das Gerät abgemeldet. Der Server speichert nur Prüfsummen, das Handy legt die Schlüssel im Schlüsselbund bzw. Keystore ab. Code: `worker/oauth.ts`, `worker/routes/oauth.ts`, `mobile/src/platform/session.ts`.

## Aufbau

React Native mit Expo, eine Codebasis für iOS und Android in `mobile/`. Logik, Texte, Katalog und Bilder teilt sich die App mit der Weboberfläche (`shared/`, `web/src/store.ts`, `web/src/recipes/`, `web/src/lib/`): Neuerungen dort landen auch in der App. `mobile/metro.config.js` tauscht nur aus, was im Browser am DOM hängt.

```bash
cd mobile
npm install
npm run typecheck
npm run check      # stehen alle Rechte und Texte in beiden Apps?
npm test
npm run web        # Vorschau im Browser, Kiepe dazu auf localhost:8787 (KIEPE_DEV_SERVER)
```

Die Vorschau im Browser zeigt alle Seiten. Kamera, Widgets, Mitteilungen und die Anmeldung über den Browser gibt es nur auf dem Gerät.

## Selbst bauen

**Ohne eigene Werkzeuge:** einmal `mobile/github-workflow.yml` nach `.github/workflows/app.yml` kopieren, dann GitHub → Actions → **App bauen** → Run workflow. Heraus kommen `Kiepe.ipa` und `Kiepe.apk`. Mit Häkchen bei „veroeffentlichen“ landen beide samt SideStore-Quelle im Release „app“.

**Auf dem Mac:** `npm run ipa` (Xcode, CocoaPods) und `npm run apk` (Java 17, Android SDK). Ergebnis in `mobile/out/`. Der Pfad zum Projekt darf keine Leerzeichen enthalten.

**In Xcode:** `npx expo prebuild -p ios`, dann `ios/Kiepe.xcworkspace` öffnen, unter Signing dein Team wählen. Andere Kennung: `KIEPE_BUNDLE_ID=de.beispiel.kiepe`.

### Android-Schlüssel

Android nimmt Updates nur an, wenn sie mit demselben Schlüssel signiert sind. Einmal anlegen und gut aufheben:

```bash
mkdir -p keys && openssl rand -hex 24 | tr -d '\n' > keys/passwort.txt && keytool -genkeypair -keystore keys/kiepe.jks -storepass:file keys/passwort.txt -alias kiepe -keyalg RSA -keysize 4096 -validity 12000 -dname CN=Kiepe
```

Der Ordner `mobile/keys/` ist von Git ausgenommen. Für GitHub Actions als Secrets hinterlegen: `KIEPE_KEYSTORE_BASE64` (`base64 -i keys/kiepe.jks`) und `KIEPE_KEYSTORE_PASSWORD`.
