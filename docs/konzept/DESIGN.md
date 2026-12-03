# Kiepe: Gestaltung

Verbindliche Grundlage für Oberfläche, PDF und öffentliche Seiten. Wer an der Oberfläche arbeitet, liest das zuerst. Vorschau: `vorschau.html`.

## 1. Richtung

- **Produkt:** Gemeinsamer Einkaufszettel und Kochbuch für einen Haushalt.
- **Charakter:** Ruhig, handwerklich, genau. Wie ein gutes Küchenmesser: man merkt die Qualität beim Benutzen, nicht an Effekten.
- **Welt:** Papierzettel vom Wochenmarkt, Satzspiegel eines Kochbuchs, Etiketten im Feinkostladen. Tinte auf Papier, freigestellte Lebensmittel auf hellem Grund.
- **Momente:**
  - im Laden mit einer Hand abhaken;
  - beim Kochen aus zwei Metern Entfernung lesen;
  - sonntags die Woche planen.
- **Signatur:**
  1. **Der Federstrich:** Abhaken streicht den Artikel mit einem gezeichneten Strich durch, wie auf Papier.
  2. **Mise en place:** Ein Gericht wird als seine ausgelegten Zutaten gezeigt, freigestellt auf Papier, wenn es kein eigenes Foto hat.

**Vergleichstest:** Passt ein Bildschirm noch, wenn man „Kiepe“ durch einen anderen App-Namen ersetzt, ist er nicht spezifisch genug.

## 2. Was es bei Kiepe nicht gibt

Quellen: Impeccable, Hallmark, Unslop.

- **Flächen und Farbe:**
  - Farbverläufe auf Flächen oder Text, farbige Glows, Blobs, Glas oder Blur als Dekor;
  - lila, Neon, reines `#000` oder `#fff`;
  - grauer Text auf farbigem Grund.
- **Karten und Aufbau:**
  - Karten-Raster mit gleich großen Kästen (Icon, Überschrift, Text) als Seitenaufbau;
  - Karten in Karten;
  - farbige Randbalken an runden Boxen;
  - Kennzahl-Kacheln (große Zahl, kleines Label);
  - Fortschrittsbalken als Schmuck. Fortschritt steht als Text da: „7 von 12 im Korb“.
- **Typografie:**
  - Großbuchstaben mit Sperrung (Eyebrows, „GANG 3“);
  - Nummern-Kicker („01 / …“);
  - Kursiv-Betonung in Überschriften;
  - Gewichte über 600;
  - negatives Tracking bei kleiner Schrift.
- **Texte und Zeichen:**
  - Emoji in der Oberfläche;
  - Begrüßungen („Guten Abend, Name“);
  - Ausrufezeichen;
  - Werbewörter (nahtlos, magisch, smart, KI-gestützt);
  - Punkte am Ende kurzer Beschriftungen.
- **Elemente:**
  - Pillen-Chips für Inhalte (Pillen nur für winzige Steuerelemente wie Filter);
  - Badges „Neu“ oder „Pro“;
  - Modals für Aufgaben, die keinen Fokus brauchen.
- **Bewegung:**
  - `transition: all`;
  - Hover-Vergrößerung;
  - Dauerschleifen, Pulsieren, Shimmer, Parallax;
  - federnde Überschwinger;
  - mehrere verschiedene Einblendungen auf einem Bildschirm.

## 3. Typografie

Zwei Familien, beide liegen schon in `public/fonts`:

- **Schibsted Grotesk** für die ganze Oberfläche. Gewichte 400 und 500, 600 nur für Zahlen im Einkaufsmodus.
- **Vollkorn** nur für Titel: Rezepttitel, Listenname, Kapitel im PDF. Gewicht 500, nie fett.

**Skala** (Faktor ungefähr 1,25, in px):

| Stufe | Größe / Zeilenhöhe | Wofür | Schrift |
|---|---|---|---|
| xs | 12 / 16 | Fußnoten, Zeitstempel | Grotesk |
| sm | 14 / 20 | Sekundärtext, Labels | Grotesk |
| md | 16 / 24 | Fließtext, Listenzeilen | Grotesk |
| lg | 20 / 28 | Zeilen im Einkaufsmodus, Kochmodus-Text | Grotesk |
| xl | 26 / 32 | Bildschirmtitel | Vollkorn 500 |
| 2xl | 34 / 40 | Rezepttitel | Vollkorn 500, Tracking −0.01em |
| 3xl | 48 / 52 | Rezepttitel im Kochmodus und PDF | Vollkorn 500, Tracking −0.02em |

- **Mengen und Preise:** rechtsbündig in eigener Spalte, deutsches Format (`1,5 kg`, `23,40 €`). `tabular-nums` nur für ganze Zahlen (Anzahl, Uhrzeit-Timer); Beträge, Dezimalzahlen und Fließtext mit `lining-nums proportional-nums`, weil das tabellarische Komma der Schibsted Grotesk zu breit ist („2 , 49 €“).
- **Brüche:** echte Zeichen (½, ¼).
- **Satzzeichen:** typografische Anführungszeichen („…“) und Gedankenstriche (–).
- **Fließtext:** höchstens 68ch breit.
- **Überschriften:** doppelt so viel Abstand darüber wie darunter.
- **Schreibweise:** Satzschreibung überall, auch für Abschnitte („Kühlregal“, nicht „KÜHLREGAL“).

## 4. Farbe (OKLCH)

Neutralfarben sind warm getönt (Farbton um 75, Papier). Es gibt **eine** Akzentfarbe: das Kiepe-Grün. Sie markiert nur die Hauptaktion eines Bildschirms, die Auswahl und den Fokus, niemals Flächen.

| Rolle | Hell | Dunkel |
|---|---|---|
| `--paper` Grund | `oklch(97.2% 0.010 80)` | `oklch(17.5% 0.008 70)` |
| `--raised` erhöhte Fläche (Eingabe, Blatt) | `oklch(99.2% 0.005 85)` | `oklch(21.5% 0.009 70)` |
| `--sunk` vertiefte Fläche | `oklch(94.2% 0.012 80)` | `oklch(14.5% 0.007 70)` |
| `--rule` Haarlinie | `oklch(24% 0.02 60 / 0.10)` | `oklch(95% 0.01 80 / 0.09)` |
| `--ink` Text primär | `oklch(23% 0.018 60)` | `oklch(94% 0.012 80)` |
| `--ink-2` sekundär | `oklch(45% 0.016 60)` | `oklch(76% 0.012 80)` |
| `--ink-3` gedämpft, abgehakt | `oklch(60% 0.012 60)` | `oklch(58% 0.01 80)` |
| `--accent` Grün | `oklch(47% 0.075 155)` | `oklch(74% 0.09 155)` |
| `--on-accent` | `oklch(98.5% 0.01 150)` | `oklch(18% 0.03 155)` |
| `--danger` | `oklch(52% 0.15 30)` | `oklch(72% 0.13 30)` |

- **Kontrast:** `ink` und `ink-2` erreichen auf `paper` mindestens 4,5 : 1.
- **Dunkelmodus:** Tiefe entsteht durch Flächenstufen und Haarlinien, nicht durch Schatten.
- **Schatten (nur hell):** `0 1px 2px oklch(24% 0.02 60 / 0.06), 0 4px 12px oklch(24% 0.02 60 / 0.05)`, nur für schwebende Elemente (Eingabeleiste, Blätter).
- **Freigestellte Fotos** bekommen `drop-shadow(0 3px 4px oklch(24% 0.02 60 / 0.18))`, damit sie auf dem Papier liegen.

## 5. Raum

- **Raster:** 4 px, nur die Abstände 4, 8, 12, 16, 20, 24, 32, 40, 56.
- **Seitenrand:** mobil 20, ab 720 px 32.
- **Gruppierung über Abstand:** 8 innerhalb einer Gruppe, 32 zwischen Gruppen. Trennlinien sind Haarlinien, keine Kästen.
- **Zeilenhöhen:**
  - Liste 56 (Foto 40);
  - Einkaufsmodus 72 (Foto 56);
  - Rezeptzutaten 52 (Foto 40);
  - Kochmodus 64 (Foto 56).
- **Radien:**
  - Eingabe und Knöpfe 10;
  - Blätter und Fotos 16;
  - Bildschirmblätter oben 20;
  - verschachtelte Radien = äußerer Radius minus Abstand.
- **Daumenzone:** Die Hauptaktion liegt unten. Die Eingabe „Was fehlt?“ ist eine unten angedockte Leiste, wie in einem Messenger.
- **Breite:**
  - Desktop: Seitenleiste 264, Inhalt bis 1200, Rezepttext 68ch;
  - mobil: alles in Lesereihenfolge gestapelt.

## 6. Bewegung

- **Easing:** eine Kurve, `cubic-bezier(0.2, 0, 0, 1)` (exponentielles Ease-out).
- **Dauern:** drei feste Werte:
  - 120 ms für Rückmeldung (Drücken, Farbe);
  - 220 ms für Zustände (Abhaken, Ein- und Ausklappen);
  - 320 ms für Bildschirmwechsel.
- **Federstrich (Signatur):** Beim Abhaken zeichnet sich eine 2 px starke Linie in `--ink-2` in 220 ms von links nach rechts über den Namen (`transform: scaleX`, Ursprung links). Gleichzeitig geht das Foto auf 45 % Deckkraft und 0 % Sättigung. Auf Android gibt es dazu `navigator.vibrate(8)`. Die Zeile rutscht erst nach 600 ms in „Im Korb“ (FLIP, 320 ms), damit man den Strich sieht und noch rückgängig machen kann.
- **Drücken:** `scale(0.98)` in 120 ms, sonst keine Hover-Bewegung. Hover ändert nur die Fläche (`--sunk`).
- **Bildschirmwechsel:** View Transitions. Rezeptfoto und Rezepttitel sind gemeinsame Elemente zwischen Karte und Rezeptseite, alles andere blendet in 320 ms über.
- **Laden:** höchstens ein Einblenden pro Bildschirm (Hauptinhalt 8 px hoch, Deckkraft 0 → 1).
- **Bewegung reduzieren:** Bei `prefers-reduced-motion` gibt es nur noch Farb- und Deckkraftwechsel.

## 7. Bausteine

- **Zeile:**
  - Aufbau: Foto oder Icon | Name (md, `ink`) mit Angabe darunter (sm, `ink-2`) | Menge rechts (tabellarisch).
  - Gesamte Zeile ist antippbar.
  - Wischen nach rechts = abhaken, nach links = Details. Langes Drücken öffnet das Schnellmenü als Blatt.
- **Regal (Kachelansicht):** freigestelltes Foto ohne Kasten auf dem Papier, Name darunter, Menge klein daneben. Abgehakt: Federstrich, das Foto verblasst. Keine farbig gefüllten Kacheln mehr.
- **Abschnitt:**
  - Kopf: Name in Satzschreibung (sm 500, `ink-2`), Anzahl rechts (sm, `ink-3`, tabellarisch).
  - Davor 32 Abstand, danach 8.
- **Eingabeleiste:** unten angedockt, `--raised`, Radius 16, Schatten wie oben. Links das Eingabefeld, rechts Mikrofon und Scan (Icons 20, Strich 1,5).
  - Erkennt Artikel („2 kg Äpfel, Milch“), Links (Rezeptimport) und Fragen („Was koche ich mit Linsen?“).
  - Darüber erscheinen Vorschläge als Zeilen, nicht als Pillen.
- **Knopf:**
  - Primär: gefüllt `--accent`, Höhe 48, Radius 10, Text 16/500.
  - Sekundär: Text in `--accent`, ohne Fläche.
  - Höchstens eine Primäraktion pro Bildschirm.
- **Blatt:** von unten, Radius 20 oben. Ersetzt Modals für alles, was keinen Fokus erzwingen muss.
- **Leerer Zustand:** ein Satz, eine Aktion, ein freigestelltes Foto (z. B. leerer Korb). Keine Illustrationen im Comic-Stil.
- **Fokus:** 2 px `--accent`, Abstand 2, sofort sichtbar.
- **Browser-Standards:** Auswahlfarbe `--accent` mit 20 %, Caret `--accent`, Scrollbalken schmal in `--rule`.

## 7a. Räume: jeder Bereich sieht anders aus

Ein System (Farben, Raster, Bewegung), aber fünf Räume mit eigener Fläche, Struktur und Schriftstimme. Man muss auf einen Blick erkennen, ob man plant, einkauft, liest oder kocht.

| Raum | Bereich | Fläche | Struktur | Stimme |
|---|---|---|---|---|
| Tisch | Heute, Plan | Papierweiß `oklch(98.4% .006 85)` | Ein großes Bild, ein kurzer Satz bzw. Tage als Spalte | Vollkorn für den Satz, Grotesk für Meta |
| Regal | Einkaufsliste | Papierweiß | Raster aus freigestellten Fotos (3 Spalten, 72 px), Gänge als Haarlinien-Überschriften | Grotesk |
| Laden | Einkaufsmodus | kühles Dunkel `oklch(17% .012 250)` | große Zeilen (76), „Gang 3“ über dem Gangnamen, Summe unten | Grotesk, Mengen 600 |
| Buch | Rezeptbibliothek, Rezept, Import | getöntes Buchpapier `oklch(95.4% .022 84)` (Rezept), Bibliothek mit großen Covern | Fließtext, hängende Ziffern, Cover statt Zeilen | Vollkorn auch im Text, Lede kursiv |
| Herd | Kochmodus | warmes Dunkel `oklch(19% .018 60)`, Akzent Bernstein `oklch(78% .11 75)` | ein Schritt, 32/40 Vollkorn, Timer als Baustein | nur Vollkorn |

Weitere Regeln:
- **Navigation:** Unten immer Heute, Einkauf, Rezepte, Plan (aktiver Eintrag in `ink`, Icon im Akzent).
- **Einkaufsmodus und Kochmodus** sind Vollbild-Modi ohne Navigation, mit „Schließen“ oben links.
- **Zeilen mit Foto** gibt es nur in der Rezept-Zutatenliste und im Einkaufsmodus.
- **Kein Bereich übernimmt die Struktur eines anderen.**

## 8. Bildschirme

1. **Heute (`/`):**
   - Kopf: Datum (sm, `ink-2`, z. B. „Dienstag, 3. Dezember“).
   - Darunter das Gericht des Abends: „Mise en place“-Bild oder Rezeptfoto, Titel (2xl Vollkorn), eine Zeile „25 Min · 4 Portionen · fehlt: Basilikum“ („Basilikum“ als Link auf die Liste). Primärknopf „Kochen“, Textlink „Rezept“.
   - Abschnitt „Einkauf“ als Auszug der Liste: 4 offene Zeilen und „8 weitere“.
   - Abschnitt „Bald wieder nötig“ als Zeilen mit „+“ rechts.
   - Unten die Eingabeleiste.
   - Ohne geplantes Gericht: drei Vorschläge aus der Sammlung als Zeilen mit Foto.
2. **Liste:**
   - Titel (xl Vollkorn), darunter „7 von 12 im Korb · mit Lea“ (sm, `ink-2`).
   - Umschalter Zeilen/Regal als Icon oben rechts.
   - Abschnitte nach Ladenreihenfolge, abgehakte Artikel unten unter „Im Korb“, eingeklappt.
3. **Einkaufsmodus:**
   - Dunkel, Bildschirm bleibt an.
   - Nur offene Artikel, Zeilen 72 hoch.
   - Abschnitt = Gang des Ladens, Fortschritt als Text im Kopf.
   - Unten fest: „Fertig“ (primär) und die Summe tabellarisch, wenn Preise bekannt sind.
4. **Rezept:**
   - Satzspiegel wie ein Kochbuch: Foto 4:3 mit Radius 16, nicht randlos.
   - Titel 2xl, Metazeile, Portionen-Stepper.
   - Zutaten mit Fotos in einer Spalte, Mengen tabellarisch rechtsbündig vor dem Namen.
   - Schritte mit hängender Nummer in Vollkorn (xl, `ink-3`) im Rand.
   - Desktop: zwei Spalten (Zutaten haften beim Scrollen).
5. **Kochmodus:** ein Schritt pro Bildschirm, Text lg bis xl, Zutaten des Schritts mit Fotos darunter, Timer als Textlink im Satz.
6. **PDF und Druck:** Satzspiegel wie Abschnitt 4, Kopf mit Foto rechts oben, Vollkorn 3xl. Fußzeile mit Quelle, Seitenzahl und QR-Code.

## 9. Texte

- Kurz, aktiv, in der Du-Form, ohne Ausrufezeichen und ohne Füllwörter.
- Knöpfe sind Verben: „Kochen“, „Teilen“, „Fertig“, „Rückgängig“.
- Fehler sagen, was passiert ist und was man tun kann: „Das Foto ist zu groß. Kiepe verkleinert es beim nächsten Versuch automatisch.“
- Zahlen immer echt, keine Platzhalter.

## 10. Prüfung vor jedem PR

**Bewertung nach Hallmark:** je Achse 1 bis 5. Unter 4 wird überarbeitet.

| Achse | Frage |
|---|---|
| Haltung | Ist die Richtung aus Abschnitt 1 erkennbar? |
| Hierarchie | Ist in zwei Sekunden klar, was primär ist? |
| Ausführung | Stimmen Raster, Kontrast, Fokus und Zustände? |
| Spezifik | Besteht der Bildschirm den Vergleichstest? |
| Zurückhaltung | Ist alles Überflüssige weg? |
| Vielfalt | Hat jeder Bildschirm seine eigene Struktur statt überall Karten? |

**Prüfliste:**

- [ ] nichts aus Abschnitt 2
- [ ] 4-px-Raster
- [ ] Kontrast 4,5 : 1
- [ ] tabellarische Zahlen
- [ ] eine Primäraktion
- [ ] Fokus, Hover, Gedrückt, Deaktiviert, Laden, Leer und Fehler gestaltet
- [ ] 320 px ohne waagrechtes Scrollen
- [ ] hell und dunkel per Screenshot geprüft
- [ ] Bewegung reduzieren geprüft
