# Datenschutzerklärung

Stand: Dezember 2026

Diese Erklärung gilt für diese Kiepe-Instanz (gemeinsame Einkaufslisten, Rezepte und Essensplanung). Kiepe ist eine private, nicht kommerzielle Anwendung. Es gibt keine Werbung, kein Tracking und keine Analyse-Dienste.

## 1. Verantwortlicher

[Vorname Nachname]
[Straße Hausnummer]
[PLZ Ort]
E-Mail: [kontakt@deine-domain.de]

## 2. Hosting und Infrastruktur (Cloudflare)

Kiepe läuft vollständig auf der Plattform von Cloudflare, Inc., 101 Townsend St., San Francisco, CA 94107, USA (in der EU: Cloudflare Germany GmbH). Genutzt werden Cloudflare Workers (Programmausführung), D1 (Datenbank), Durable Objects (Echtzeit-Abgleich der Listen), R2 (Speicher für Fotos, falls eingerichtet) und Workers AI (siehe Abschnitt 9).

Beim Aufruf verarbeitet Cloudflare technisch notwendige Verbindungsdaten (IP-Adresse, Zeitpunkt, aufgerufene Adresse, Browser-Kennung), um die Seite auszuliefern und vor Angriffen zu schützen. Cloudflare speichert Betriebsprotokolle nur kurzzeitig.

Mit Cloudflare besteht ein Vertrag zur Auftragsverarbeitung (Art. 28 DSGVO). Cloudflare ist unter dem EU-US Data Privacy Framework zertifiziert. Für Übermittlungen in die USA gelten zusätzlich die EU-Standardvertragsklauseln.

Rechtsgrundlage: Art. 6 Abs. 1 lit. f DSGVO (sicherer, zuverlässiger Betrieb) und lit. b (Bereitstellung des Dienstes).

## 3. Konto

Für ein Konto speichern wir Name, E-Mail-Adresse, ein verschlüsseltes Passwort (nur als Hash, nie im Klartext), Sprache, Design-Einstellungen und Zeitpunkte von Anmeldung und letzter Nutzung. Die Anmeldung erfolgt über ein Sitzungs-Cookie (siehe Abschnitt 12).

Neue Konten gibt es nur per Einladung oder bei offener Registrierung. Die erste Person wird Administrator.

Rechtsgrundlage: Art. 6 Abs. 1 lit. b DSGVO.

## 4. Inhalte, die du anlegst

Gespeichert wird, was du in Kiepe einträgst:

- Listen und Artikel (Name, Menge, Notizen, Fotos, Preise, Fälligkeiten, Bereich), Vorrat und Vorlagen
- Einkaufsverlauf (welcher Artikel wann gekauft wurde, ggf. in welchem Geschäft) für Statistik und die Vorschläge „Bald wieder nötig“
- Rezepte, Kochbücher, Ordner, Tags, Bewertungen, Kochverlauf, Notizen, Kommentare, Essensplan und Fotos
- Kundenkarten (Name und Nummer bzw. Barcode der Karte)
- eigene Icons, gelernte Zuordnungen und Geschäfte mit Gang-Reihenfolge

Fotos werden im Browser verkleinert und dann in der Datenbank bzw. in R2 gespeichert. Diese Daten sind nur für dich und die Personen sichtbar, mit denen du sie teilst.

Rechtsgrundlage: Art. 6 Abs. 1 lit. b DSGVO.

## 5. Teilen, Haushalt und Gast-Links

Wenn du eine Liste oder ein Kochbuch teilst oder jemanden in deinen Haushalt einlädst, sehen die Mitglieder die gemeinsamen Inhalte sowie Namen der anderen Mitglieder und wer welche Änderung gemacht hat (Verlauf).

Gast-Links und öffentliche Rezept-Links kann jede Person öffnen, die den Link kennt. Ein öffentlicher Rezept-Link zeigt Titel, Foto, Zutaten, Schritte und Notizen des Rezepts. Du kannst jeden Link jederzeit widerrufen.

Ist die Personensuche eingeschaltet, finden dich andere Nutzer dieser Instanz beim Einladen über deinen Namen.

## 6. E-Mails

Kiepe verschickt E-Mails nur für Einladungen, Passwort-Links, Bestätigungen und, falls du ihn einschaltest, den täglichen Überblick.

[Zutreffendes stehen lassen:]
- Versand über Resend (Resend, Inc., 2261 Market Street #5039, San Francisco, CA 94114, USA). Übermittelt werden Empfängeradresse, Betreff und Inhalt der E-Mail. Mit Resend besteht ein Vertrag zur Auftragsverarbeitung, für die Übermittlung in die USA gelten die EU-Standardvertragsklauseln.
- Versand über Cloudflare Email Routing (siehe Abschnitt 2).

Den Tagesüberblick kannst du unter Einstellungen → Benachrichtigungen jederzeit abbestellen.

## 7. Push-Benachrichtigungen

Wenn du Benachrichtigungen erlaubst, speichern wir die Push-Adresse deines Geräts. Die Nachrichten (z. B. „Ich gehe einkaufen“) laufen über den Push-Dienst deines Browsers: Apple, Google oder Mozilla. Die Inhalte sind dabei Ende-zu-Ende verschlüsselt.

Du kannst Benachrichtigungen in den Einstellungen oder im Browser jederzeit abschalten.

Rechtsgrundlage: Art. 6 Abs. 1 lit. a DSGVO (Einwilligung).

## 8. Rezept-Import von Webseiten und Social Media

Fügst du einen Link ein (Webseite, Instagram, TikTok, YouTube, Pinterest, Facebook, Threads, X), ruft der Kiepe-Server diese Seite ab, um Rezept, Beschreibung und Titelbild zu lesen. Dabei sehen die Betreiber dieser Seiten die Anfrage des Servers, nicht deine IP-Adresse.

Gespeichert werden das Rezept, der Originaltext, der Name des Accounts und der Link.

## 9. KI-Funktionen (Cloudflare Workers AI)

Folgende Funktionen nutzen Cloudflare Workers AI:

- Rezepte aus Fotos und PDFs lesen
- Nährwerte schätzen
- Rezepte übersetzen
- Beschreibungen von Social-Media-Beiträgen ordnen
- Bilder erstellen

Dafür werden die jeweiligen Inhalte (z. B. das Foto, der Rezepttext oder die Bildbeschreibung) an Workers AI übermittelt. Cloudflare nutzt diese Daten nicht zum Training von Modellen und speichert sie nicht über die Verarbeitung hinaus.

Für Limits zählt Kiepe nur, wie viel jede Person pro Tag nutzt (Anzahl und Verbrauch), nicht die Inhalte.

## 10. Barcode-Scan (Open Food Facts)

Scannst du einen Strichcode, fragt dein Browser den Produktnamen direkt bei Open Food Facts ab (Open Food Facts, 21 rue des Iris, 94700 Maisons-Alfort, Frankreich). Dabei wird der Barcode übermittelt und Open Food Facts sieht deine IP-Adresse.

Diese Funktion ist freiwillig.

## 11. API-Zugänge und KI-Assistenten (MCP)

Erzeugst du einen API-Token, speichern wir nur einen Hash davon, dazu Name, Rechte und den Zeitpunkt der letzten Nutzung. Verbindest du einen KI-Assistenten über MCP, erhält dieser die Inhalte, die du über das Werkzeug abfragst.

Für den Assistenten gilt die Datenschutzerklärung seines Anbieters.

**Erweiterungen:** Installierst du eine Erweiterung, speichern wir ihre Beschreibung (Manifest), den Webhook-Schlüssel und einen Token-Hash. Die Erweiterung erhält über ihren Zugang die Daten, die ihre Rechte erlauben (z. B. Rezepte oder Essensplan), und Kiepe schickt Änderungen an die Adresse ihres Betreibers. Für die Verarbeitung dort ist der Betreiber der Erweiterung verantwortlich. Du kannst Erweiterungen jederzeit trennen oder entfernen.

## 12. Cookies und Speicher im Browser

Kiepe setzt ein einziges, technisch notwendiges Cookie für die Anmeldung (`kiepe_session`, gilt bis zur Abmeldung bzw. bis die Sitzung abläuft). Zusätzlich speichert dein Browser Daten für die Offline-Nutzung und deine Geräteeinstellungen (localStorage, Cache des Service Workers). Diese Daten bleiben auf deinem Gerät.

Es gibt keine Tracking- oder Werbe-Cookies und keine externen Schriften oder Skripte. Alle Schriften liegen auf diesem Server.

Rechtsgrundlage: § 25 Abs. 2 Nr. 2 TDDDG (unbedingt erforderlich).

## 13. Sicherheitsprotokoll

Für Sicherheit und Missbrauchsschutz protokolliert Kiepe sicherheitsrelevante Vorgänge mit IP-Adresse, z. B. Anmeldungen, Passwortänderungen und Verwaltungsaktionen. Zusätzlich zählt Kiepe kurzzeitig Anfragen, um Missbrauch zu begrenzen.

Rechtsgrundlage: Art. 6 Abs. 1 lit. f DSGVO.

## 14. Speicherdauer

| Was | Wie lange |
|---|---|
| Konto und Inhalte | bis du sie oder dein Konto löschst |
| Sitzungen | bis zur Abmeldung bzw. bis zum Ablauf |
| Verlauf in gemeinsamen Listen | 90 Tage |
| Sicherheitsprotokoll | 365 Tage |
| Zähler für Missbrauchsschutz und KI-Limits | wenige Tage |
| Einladungs- und Gast-Links | bis zum Ablauf oder Widerruf |

Unter Einstellungen → Daten & Konto kannst du alle deine Daten exportieren und dein Konto löschen. Gemeinsame Listen gehen dabei an ein anderes Mitglied über, statt gelöscht zu werden.

## 15. Deine Rechte

Du hast das Recht auf:

- Auskunft (Art. 15 DSGVO)
- Berichtigung (Art. 16)
- Löschung (Art. 17)
- Einschränkung der Verarbeitung (Art. 18)
- Datenübertragbarkeit (Art. 20)
- Widerspruch gegen Verarbeitungen auf Grundlage berechtigter Interessen (Art. 21)
- Widerruf erteilter Einwilligungen mit Wirkung für die Zukunft (Art. 7 Abs. 3)

Melde dich dafür unter der oben genannten E-Mail-Adresse.

Außerdem kannst du dich bei einer Datenschutz-Aufsichtsbehörde beschweren, z. B. bei der Behörde deines Bundeslandes: [zuständige Behörde, z. B. Landesbeauftragte(r) für Datenschutz in deinem Bundesland].

## 16. Änderungen

Ändern sich die Funktionen von Kiepe, passen wir diese Erklärung an. Die aktuelle Fassung steht immer unter /datenschutz.
