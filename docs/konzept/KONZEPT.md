# Kiepe 2.0: Konzept im Detail

Dieses Dokument erklärt jede geplante Änderung und jede neue Ansicht: was sie tut, wie sie Schritt für Schritt funktioniert und warum sie so gedacht ist. Dazu gehören `DESIGN.md` (verbindliche Gestaltungsregeln), `PLAN.md` (Reihenfolge der Umsetzung) und `prototyp.html` (zum Durchklicken, mit Vergleich zur heutigen Kiepe).

---

## 0. Warum überhaupt?

Die Vergleichsbilder im Prototyp zeigen vier Probleme der heutigen Kiepe:

1. **Alles sieht gleich aus.** Grüne Kacheln, grüne Knöpfe, grüne Farbflächen in jedem Bereich. Liste, Rezepte und Plan unterscheiden sich kaum, und Grün verliert seine Bedeutung („hier tippen“), weil es überall ist.
2. **Zu viele gleichwertige Aktionen.**
   - Die Liste hat oben sieben Symbole.
   - Ein Rezept bietet „Kochen“, „Auf die Liste“, „Einplanen“, Sterne, Tags und vier Symbole gleichzeitig.
   - Wer Kiepe zum ersten Mal sieht, weiß nicht, wo er anfangen soll.
3. **Kein Überblick.** Kiepe startet in einer Liste. Was heute gekocht wird, ob jemand gerade einkauft und was bald fehlt, steht an drei verschiedenen Stellen.
4. **Rezepte ohne Foto wirken leer.** Ein Buchstabe auf einer Farbfläche („S“) sagt nichts über das Gericht.

Das Ziel ist nicht „mehr Funktionen“, die meisten gibt es schon. Ziel ist, dass man jede Funktion sofort findet und dass sich Kiepe wie ein durchdachtes Werkzeug anfühlt.

## 1. Grundprinzipien und warum

| Prinzip | Was es bedeutet | Warum |
|---|---|---|
| Eine Hauptaktion pro Bildschirm | Genau ein gefüllter Knopf: „Kochen“, „Einkaufen“, „Fertig“, „Speichern“ | Einsteiger sehen sofort, was dran ist. Profis finden den Rest eine Ebene tiefer. |
| Rückgängig statt Nachfragen | Kein „Bist du sicher?“. Nach jeder Aktion erscheint kurz „Rückgängig“. | Nachfragen bremsen bei jeder Aktion. Rückgängig schützt nur, wenn man es braucht. |
| Räume | Jeder Bereich hat eigene Fläche, Struktur und Schrift (Abschnitt 3) | Man erkennt in einer halben Sekunde, wo man ist. |
| Daumenzone | Eingabe und Hauptaktion liegen unten | Handys werden mit einer Hand bedient, besonders im Laden. |
| Ehrliche Daten | Fortschritt und Zahlen als Text („6 von 8 offen“), keine Schmuck-Balken | Schmuck sieht nach Vorlage aus. Text sagt genau, was los ist. |
| Keine KI-Optik | Keine Verläufe, Pillen, Großbuchstaben-Etiketten, Emoji (siehe `DESIGN.md` Abschnitt 2) | Genau diese Muster lassen Apps beliebig wirken. |

## 2. Navigation: vier Bereiche und zwei Modi

**Unten, immer sichtbar:** Heute · Einkauf · Rezepte · Plan.

- **Warum genau diese vier?** Sie entsprechen den vier Situationen im Alltag: überblicken, einkaufen, ein Rezept suchen oder lesen, die Woche planen.
- **Was ist mit Kundenkarten, Statistik, Vorrat, Einstellungen und Verwaltung?** Diese Bereiche braucht man seltener. Sie liegen in einem Blatt, das sich über das Profilbild oben rechts auf „Heute“ öffnet. Die Kundenkarten bekommen dort einen großen Eintrag. Im Laden erreicht man sie zusätzlich aus dem Einkaufsmodus mit einem Tipp, denn genau dort braucht man sie.
- **Zwei Vollbild-Modi ohne Navigation:** Einkaufsmodus und Kochmodus. Man betritt sie bewusst („Einkaufen“, „Kochen“) und verlässt sie oben links. Warum ohne Navigation: In diesen Momenten soll nichts ablenken, und ein versehentlicher Tipp auf „Rezepte“ im Laden wäre ärgerlich.
- **Desktop:** Statt der Leiste unten gibt es links eine Seitenleiste mit denselben vier Bereichen. Der Inhalt nutzt die Breite, zum Beispiel Rezepte zweispaltig mit haftender Zutatenliste.

## 3. Die fünf Räume

| Raum | Bereiche | Fläche | Gedanke |
|---|---|---|---|
| Tisch | Heute, Plan | Papierweiß | Der Küchentisch, an dem man kurz draufschaut und plant |
| Regal | Einkaufsliste | Papierweiß, Fotoraster | Man sieht die Dinge, wie sie im Laden liegen |
| Laden | Einkaufsmodus | kühles Dunkel | Unterwegs, oft grelles Licht, eine Hand frei: groß, kontrastreich, nur das Nötige |
| Buch | Rezepte, Rezept, Import | getöntes Buchpapier | Lesen und Stöbern wie in einem Kochbuch |
| Herd | Kochmodus | warmes Dunkel, Bernstein | Abends, aus Abstand lesbar, blendet nicht, wirkt warm |

Gleich bleiben überall: Raster, Schriften, Bewegung, Navigation, Verhalten der Knöpfe. So bleibt es ein System, nur eben mit Orten.

---

## 4. Heute (neuer Startbildschirm)

**Wozu:** Beim Öffnen sieht man in drei Sekunden, was ansteht, ohne zu suchen.

**Aufbau von oben nach unten:**
1. Datum, klein: „Dienstag, 3. Dezember“. Keine Begrüßung („Guten Abend, …“ ist Füllstoff).
2. Das Gericht des Abends als großes Bild (Foto oder Mise en place, siehe unten).
3. Name des Gerichts groß, darunter eine Zeile: „25 Min · für 4 · es fehlt Basilikum“.
4. Hauptknopf „Kochen“, daneben der Textlink „Zum Rezept“.
5. Die Notiz: zwei bis drei Sätze in Vollkorn, die den Tag zusammenfassen.
6. Unten die Eingabeleiste „Was fehlt?“ über der Navigation.

**Welches Gericht erscheint? Schritt für Schritt:**
1. Gibt es für heute einen Eintrag im Essensplan? Dann dieses Gericht.
2. Sonst: Ist es vor 14 Uhr und für morgen etwas geplant, das Vorbereitung braucht (einweichen, marinieren)? Dann dieses Gericht mit dem Hinweis „morgen“.
3. Sonst: drei Vorschläge aus der eigenen Sammlung als Zeilen mit Bild. Bevorzugt werden lange nicht gekochte Rezepte, Saison und Rezepte, für die schon viel im Vorrat oder auf der Liste ist. Ein Tipp plant das Gericht für heute ein.
4. Ist die Sammlung leer: „Noch keine Rezepte. Füge einen Link von Instagram, TikTok oder einer Webseite ein.“ mit Eingabefeld.

**„Es fehlt Basilikum“:** Für jede Zutat des Rezepts wird geprüft, ob sie auf einer Liste steht, im Vorrat „voll“ oder „genug“ ist oder eine Grundzutat ist (Salz, Wasser, Pfeffer, Öl). Was übrig bleibt, „fehlt“. Ein Tipp auf das Wort legt die Zutat auf die Standardliste. Bei mehreren: „es fehlen 3 Zutaten“ mit dem Blatt „Alle auf die Liste“.

**Mise en place (das Bild aus ausgelegten Zutaten):**
- **Warum:** Viele importierte Rezepte haben kein gutes Foto. Ein Buchstabe auf Farbe sagt nichts, ausgelegte Zutaten sagen sofort „Tomaten, Nudeln, Basilikum“ und sehen hochwertig aus, weil die Zutatenbilder einheitlich fotografiert sind.
- **Wie:**
  1. Kiepe nimmt die erkannten Zutaten des Rezepts (siehe Zutatenbilder), ohne Grundzutaten wie Salz oder Wasser.
  2. Es sortiert nach Bedeutung: die erste Zutat und große Mengen zuerst. Höchstens sieben kommen ins Bild.
  3. Es legt sie nach einer von sechs festen Kompositionen aus (Positionen, Größen, leichte Drehung). Welche Komposition, ergibt sich aus der Rezept-ID. Dasselbe Rezept sieht also immer gleich aus, verschiedene Rezepte unterschiedlich.
  4. Das Bild wird nicht gespeichert, sondern im Browser aus den vorhandenen Zutatenbildern zusammengesetzt. Das kostet keinen Speicher und kein KI-Kontingent.
- **Hat ein Rezept ein echtes Foto,** wird immer das Foto gezeigt.

**Die Notiz (der Satz):** wird ohne KI aus vorhandenen Daten gebaut:

| Baustein | Quelle | Priorität |
|---|---|---|
| „Lea ist gerade im Laden“ | Benachrichtigung „Ich gehe einkaufen“ in den letzten 90 Minuten, ohne „Einkauf erledigt“ | 1 |
| „Du bist im Laden, 5 von 8 im Korb“ | eigener aktiver Einkaufsmodus | 1 |
| „Die Linsen heute Abend einweichen“ | Vorbereitungsschritt des Gerichts von morgen | 2 |
| „Auf dem Wocheneinkauf stehen 8 Artikel“ | offene Artikel der Standardliste | 3 |
| „Milch und Eier sind bald wieder nötig“ | die ersten zwei Nachkauf-Vorschläge | 4 |
| „Donnerstag gibt es Linsen-Bolognese“ | nächster geplanter Tag nach heute | 5 |

- **Ablauf:**
  1. Alle zutreffenden Bausteine werden gesammelt.
  2. Die drei mit der höchsten Priorität werden ausgewählt.
  3. Sie werden mit festen Satzvorlagen verbunden: Einzahl/Mehrzahl, „und“ bzw. „,“ in Aufzählungen, relative Tage („heute Abend“, „morgen“, „Donnerstag“, ab nächster Woche „am 12. Dezember“).
  4. Jedes Hauptwort ist ein Link: „Milch“ legt Milch auf die Liste, der Gerichtname öffnet das Rezept, „Wocheneinkauf“ öffnet die Liste.
- **Datenquelle:** Ein einziger, neuer Endpunkt `/api/today` liefert alle Bausteine auf einmal und nutzt die zwischengespeicherten Werte. Das ist sparsam für D1.
- **Warum ohne KI:** Ein Satz aus Vorlagen ist immer wahr, sofort da, offline verfügbar und kostet nichts.

**Die Eingabeleiste „Was fehlt?“ (überall gleich, außer in den Modi):**
- **Warum unten:** Daumenzone. Sie ersetzt das heutige Eingabefeld oben in der Liste.
- **Was sie versteht** (Erkennung im Browser, in dieser Reihenfolge):
  1. Ein Link (http…): Rezeptimport, auch Instagram, TikTok, YouTube und Pinterest. Der Import öffnet sich mit Ladeanzeige.
  2. Eine Frage (endet mit „?“ oder beginnt mit „was“, „wie“, „welche“): Suche in der eigenen Sammlung. „Was koche ich mit Linsen?“ zeigt Rezepte mit Linsen, sortiert nach dem, was schon da ist.
  3. Alles andere: Artikel. „2 kg Äpfel, Milch und Brot“ wird wie heute zerlegt und landet auf der aktuellen bzw. der Standardliste.
- **Rückmeldung:** Über der Leiste erscheint kurz eine Zeile „3 Artikel auf Wocheneinkauf · Rückgängig“.
- **Während des Tippens** erscheinen Vorschläge als Zeilen mit Bild (Katalog, gelernte Artikel), nicht als Pillen.
- **Rechts** Mikrofon (Spracheingabe, gibt es schon) und Strichcode-Scan (gibt es schon).

---

## 5. Einkauf: das Regal

**Wozu:** Die Liste schreiben und planen, gemeinsam mit dem Haushalt.

**Aufbau:**
- **Kopf:** Listenname groß (Vollkorn). Ein Tipp darauf öffnet die Listenauswahl als Blatt. Das ersetzt die Reihe „Neue Liste“ oben.
- **Darunter:** „6 von 8 offen · mit Lea“ und rechts der Hauptknopf „Einkaufen“.
- **Inhalt:** Abschnitte nach der Reihenfolge des gewählten Ladens (gibt es schon: gelernte Gang-Reihenfolge). Pro Abschnitt eine Haarlinien-Überschrift und darunter ein Raster aus freigestellten Fotos mit Name und Menge.
- **Unten:** „Im Korb“ (eingeklappt), dann die Eingabeleiste.

**Die sieben Symbole von heute:**

| Heute | Neu |
|---|---|
| Rückgängig | erscheint nach jeder Aktion kurz als Text |
| QR-Teilen, Teilen, Benachrichtigen | zusammen in „Teilen“ (Blatt) |
| Verlauf, Listeneinstellungen | im Blatt „Mehr“ |
| Ansicht | ein Umschalter Raster/Zeilen oben rechts |

**Abhaken mit dem Federstrich, Schritt für Schritt:**
1. Tipp auf einen Artikel. Sofort (0 ms) bekommt man ein kurzes Vibrieren auf Android, und die Änderung wird gespeichert, für den Haushalt live wie heute.
2. 0 bis 220 ms: Eine Linie zeichnet sich von links nach rechts durch den Namen, das Foto wird grau und blass.
3. 600 ms: Der Artikel gleitet in 320 ms nach unten in „Im Korb“, die übrigen rücken nach (FLIP-Animation, keine Sprünge).
4. Ein zweiter Tipp innerhalb dieser 600 ms nimmt es ohne Bewegung zurück. Später geht es mit einem Tipp in „Im Korb“ oder über „Rückgängig“.

- **Warum die Pause:** Man sieht, was man getan hat, und kann sich korrigieren, bevor sich die Liste umsortiert. Genau das macht Listen heute oft hektisch.
- **Warum ein Strich:** So hakt man auf Papier ab. Es ist sofort verständlich und das Erkennungszeichen von Kiepe.

**Weitere Gesten:**
- Langes Drücken öffnet das Detailblatt (Menge, Notiz, Foto, Preis, Bereich, wie heute).
- Wischen nach links öffnet ebenfalls die Details.
- Wischen nach rechts hakt ab. Im Raster ist Wischen nicht möglich, dort gilt Tippen.

**Zeilen statt Raster:** Wer lieber eine dichte Liste möchte (viele Artikel, kleiner Bildschirm), schaltet oben rechts um. Die Einstellung wird pro Gerät gemerkt.

**Bilder:**
- **Stil „Fotos“:** Ist er eingestellt (Standard für neue Konten), zeigt jedes Katalogprodukt sein Zutatenfoto, wo es eines gibt, sonst das bisherige Symbol.
- **Eigene Artikel** bekommen das passende Zutatenfoto, wie heute schon.
- **Die Stile „frisch“ und „klassisch“** bleiben wählbar.

---

## 6. Einkaufsmodus (neu)

**Wozu:** Im Laden zählt nur, was noch fehlt und wo es liegt. Die normale Liste ist dafür zu kleinteilig.

**Betreten:** „Einkaufen“ in der Liste oder in der Notiz auf „Heute“. Dabei passiert automatisch:
1. **Laden wählen:** Der zuletzt genutzte Laden ist vorausgewählt, ein Tipp auf den Namen wechselt. Ohne Läden gilt die Standardreihenfolge der Bereiche.
2. **Bildschirm bleibt an:** Wake Lock, gibt es schon im Kochmodus.
3. **Haushalt benachrichtigen:** „Ich gehe einkaufen“ wird gesendet, falls in den Einstellungen gewünscht (Standard: an). Die anderen sehen es in ihrer Notiz auf „Heute“.

**Aufbau:**
- **Kopf:** „Schließen“ links, Ladenname, rechts groß die Zahl der offenen Artikel.
- **Gänge:** Abschnitte heißen hier „Gang 3 · Kühlregal“. Die Nummer ist die Position in der Reihenfolge des Ladens. Wer mag, kann einen Gang umbenennen, der Name gilt dann nur für diesen Laden.
- **Zeilen:** 76 Pixel hoch, Foto 56, Name groß, Menge fett rechts.
- **Unten:**
  - links die Summe, wenn Preise bekannt sind (aus den Artikeldetails bzw. später vom Kassenbon);
  - rechts der Hauptknopf „Fertig“;
  - ein kleiner Kartensymbol-Knopf über der Summe öffnet die Kundenkarte des Ladens als Vollbild mit hellem Strichcode.

**Abhaken:** Gleicher Federstrich, aber die Zeile verschwindet nach 600 ms ganz aus der Ansicht (statt nach unten zu wandern). Im Laden interessiert nur noch, was fehlt.

**„Fertig“, Schritt für Schritt:**
1. Ein Blatt zeigt „7 von 8 gekauft, 23,40 €“. Darunter die nicht gekauften Artikel mit der Wahl „Auf der Liste lassen“ (Standard) oder „Entfernen“.
2. Optional: „Kassenbon fotografieren“. Das füllt Preise nach (Etappe 3).
3. „Abschließen“: Käufe werden wie heute im Verlauf gespeichert (Statistik, Nachkauf), der Haushalt bekommt „Einkauf erledigt“, zurück zur Liste.

**Warum dunkel:** Im Laden ist das Licht hell und bläulich. Ein dunkler, kontrastreicher Bildschirm ist dort besser lesbar und hebt sich klar von der Planungsliste ab. Man weiß sofort: Jetzt bin ich im Einkaufsmodus.

---

## 7. Rezepte: das Bücherregal

**Wozu:** Stöbern und Wiederfinden, nicht verwalten.

**Aufbau:**
- Titel „Rezepte“, Suchfeld („Suchen in 214 Rezepten“). Die Suche versteht wie heute Titel, Zutaten, Tags, „Phrasen“ und Ausschlüsse.
- **Filter als Wörter:** Alle · Schnell (unter 30 Minuten) · Vegetarisch (keine Fleisch- und Fischzutaten laut Zutatenbildern) · Lange her (über 60 Tage nicht gekocht). Weitere Filter und intelligente Ordner (gibt es schon) über „Mehr“.
- **Oben breit:** das nächste geplante Gericht. Darunter ein zweispaltiges Raster aus Covern mit Titel und einer Meta-Zeile (Herkunft, Zeit oder „7 mal gekocht“).
- **Cover** = Foto oder Mise en place auf einer leicht getönten Fläche. Der Farbton ergibt sich aus der Hauptzutat: Tomate warm, Kräuter grünlich, Fisch kühl. Er ist sehr zurückhaltend, damit das Raster ruhig bleibt.
- **Kochbücher und Ordner:** ein Wechsler über dem Titel („Alle Kochbücher“ ▾), statt der heutigen Reihe aus Pillen und Auswahlfeldern.
- **Neues Rezept:** über die Eingabeleiste (Link einfügen) oder über „+“ oben rechts (leer anfangen, Foto scannen, Datei importieren).

**Warum Cover statt Listen:** Rezepte merkt man sich über das Aussehen. Ein Raster mit Bildern ist schneller zu durchsuchen als Text. Mit Mise en place hat endlich jedes Rezept ein Bild.

---

## 8. Rezept: die Kochbuchseite

**Aufbau** (mobil, auf dem Desktop zweispaltig):
1. Oben „Zurück“ und „Teilen“. Alles Weitere unter „…“: Bearbeiten, PDF, Drucken, Einplanen, In anderes Kochbuch, Löschen.
2. Bild (4:3, abgerundet, nicht randlos: wie ein Foto in einem Buch).
3. Kleine Zeile „Hauptgericht · Italien“ (aus Tags), dann der Titel groß in Vollkorn.
4. Eine kursive Einleitung (die Beschreibung), wenn vorhanden.
5. Meta-Zeile: „Vorbereitung 10 Min · Kochen 15 Min · für 4“. „4“ ist antippbar und öffnet den Portionen-Regler, Skalieren gibt es schon.
6. **Zutaten:** Bild, Menge rechtsbündig, Name in Vollkorn. Ein Tipp auf eine Zeile öffnet ein kleines Blatt: „Auf die Liste“, „Ich habe nur 300 g“ (Skalieren nach Zutat, gibt es schon), umrechnen.
7. **Zubereitung** mit hängenden Ziffern. Zeiten im Text sind Timer-Links (gibt es schon), Temperaturen umrechenbar (gibt es schon).
8. Notizen, Nährwerte, Quelle (bei Social Media mit Account und Originaltext), Kochverlauf, Kommentare: ruhig darunter, ohne Kästen.
9. **Unten fest:** „für 4 · 25 Min“ und der Hauptknopf „Kochen“.

**Was ist mit „Auf die Liste“ und „Einplanen“?**
- „Auf die Liste“ steht als Textlink über den Zutaten: „Fehlende auf die Liste (3)“. Das ist genauer als heute, weil Vorrat und Liste berücksichtigt werden.
- „Einplanen“ liegt unter „…“ und im Plan selbst.

Warum: Kochen ist die häufigste Aktion. Die anderen sind wichtig, aber nicht gleichrangig.

**Warum Buchpapier und Vollkorn im Text:** Rezepte liest man, man bedient sie nicht. Eine Buchschrift auf warmem Papier liest sich ruhiger und unterscheidet den Bereich sofort von Liste und Plan.

---

## 9. Kochmodus: am Herd

**Ablauf:**
1. **Bereitstellen** (Schritt 0, gibt es schon): alle Zutaten mit Bild und Menge zum Abhaken, Portionen einstellbar.
2. **Schritte:** pro Bildschirm ein Schritt. Oben eine kleine Fortschrittsleiste aus Strichen (das ist hier Information, keine Deko) und „3 von 5“. Die Ziffer steht groß in Vollkorn, der Text in Vollkorn 32 Punkt, aus zwei Metern lesbar.
3. **Timer:** Kommt im Schritt eine Zeit vor, erscheint darunter ein Timer-Baustein in Bernstein. Ein Tipp startet ihn. Laufende Timer bleiben unten sichtbar, auch in anderen Schritten und Bereichen; das gibt es schon, es wird nur neu gestaltet.
4. **Zutaten dieses Schritts** unten mit Bild und Menge (gibt es schon).
5. **Bedienung:** Weiter und Zurück unten, Wischen, Pfeiltasten, Sprachsteuerung („weiter“, „zurück“, „Timer“) und Vorlesen, alles wie heute.
6. **Ende:** „Fertig“. Danach erscheinen Bewertung und Notiz (gibt es schon), der Kochverlauf wird gespeichert, zurück zu „Heute“.

**Warum warmes Dunkel und Bernstein:** Abends in der Küche blendet ein weißer Bildschirm. Bernstein ist warm und gut sichtbar, und es unterscheidet den Kochmodus vom kühlen Einkaufsmodus.

---

## 10. Plan: der Wochenzettel

**Aufbau:**
- Titel „Diese Woche“, darunter „2. bis 8. Dezember · mit Lea“. Wischen wechselt die Woche.
- **Sieben Zeilen:** Tag (Vollkorn) und Datum, Gericht mit Meta-Zeile, kleines Bild rechts. Heute ist im Akzent markiert.
- **Leere Tage:** „Noch frei · Vorschlag: Kürbissuppe“. Der Vorschlag ist ein Link, ein Tipp plant ihn ein.
- **Notizen statt Gericht** sind möglich („Bei Oma“, „Reste“), das gibt es schon.
- **Unten fest:** „14 Zutaten für die Woche“ und der Hauptknopf „Auf die Liste“. Gleiche Zutaten werden zusammengerechnet, Vorrat wird abgezogen (gibt es schon).

**Woher kommen die Vorschläge?** Ohne KI, mit einer Punktzahl pro Rezept:

| Kriterium | Wirkung |
|---|---|
| Lange nicht gekocht | + |
| Passt zur Saison (Saisonkalender, Etappe 3) | + |
| Nutzt Zutaten, die diese Woche schon gebraucht werden (weniger Reste) | + |
| Viel davon im Vorrat | + |
| Diese Woche schon ähnlich (gleiche Hauptzutat) | − |
| Unter 30 Minuten an Wochentagen | + |
| Bewertung | + |

Die drei besten Rezepte werden reihum vorgeschlagen. Später gibt es zusätzlich „Woche mit KI planen“ (Etappe 3).

**Bedienung:**
- Langes Drücken auf einen Tag hebt ihn an, dann lässt er sich auf einen anderen Tag ziehen.
- Ein Tipp öffnet das Rezept.
- Einen leeren Tag tippen öffnet die Suche.

**Vorbereitung:** Hat ein Gericht einen Vorbereitungsschritt (einweichen, marinieren, auftauen), erscheint er in der Meta-Zeile („Linsen am Vorabend einweichen“), am Vortag in der Notiz auf „Heute“ und als Push-Erinnerung (gibt es schon).

---

## 11. Import: vom Beitrag zum Rezept

**Wege hinein:** Link in die Eingabeleiste, „Teilen → Kiepe“ auf dem Handy (gibt es schon), Lesezeichen am Desktop (gibt es schon), PDF und Foto scannen (gibt es schon), Osta-PDFs (gibt es schon).

**Ablauf** (die Technik gibt es seit heute):
1. Kiepe erkennt die Plattform, liest Beschreibung und Titelbild, folgt Rezeptlinks, ordnet die Beschreibung mit Workers AI oder dem eigenen Leser.
2. **Die neue Ansicht zeigt ehrlich das Ergebnis:**
   - Kopf: „Aus Instagram“, Titel, Account und Datum.
   - Bild: Titelbild oder Mise en place.
   - Eine Tabelle „Zutaten: 9 erkannt“, „Schritte: 5 erkannt“, „Portionen: 4“, „Zeit: nicht angegeben“ (in Ocker statt Rot: fehlt, ist aber kein Fehler).
   - Eine Reihe der erkannten Zutatenbilder als schneller Plausibilitätsblick.
   - „Originaltext“ zum Aufklappen.
3. **Unten:** „Bearbeiten“ (öffnet den Editor mit allem vorausgefüllt) und der Hauptknopf „Speichern“.

**Warum so:** Bei Social Media ist das Ergebnis nie garantiert perfekt. Wer sieht, was erkannt wurde und was fehlt, vertraut dem Import und weiß, ob er nacharbeiten muss.

---

## 12. Bewegung: was sich wann wie bewegt

| Moment | Bewegung | Dauer |
|---|---|---|
| Knopf drücken | wird minimal kleiner | 120 ms |
| Abhaken | Federstrich, Foto blass, nach 600 ms in den Korb (FLIP) | 220 ms + 320 ms |
| Blatt öffnen | gleitet von unten | 320 ms |
| Wechsel zwischen Bereichen | Überblenden | 320 ms |
| Rezeptkarte → Rezept | Bild und Titel wandern an ihre neue Stelle (View Transition) | 320 ms |
| Kochmodus-Schritt | Text gleitet 16 px seitlich und blendet über | 220 ms |
| Laden eines Bildschirms | Hauptinhalt 8 px hoch, einblenden (nur einmal) | 220 ms |

- **Alles mit einer Kurve:** schnell los, sanft aus (`cubic-bezier(0.2, 0, 0, 1)`).
- **Keine Federn, kein Pulsieren, keine Dauerschleifen.**
- **„Bewegung reduzieren“:** Ist es im System eingeschaltet, bleiben nur Farbwechsel.

**Warum so sparsam:** Bewegung soll erklären, was passiert ist (wohin ist der Artikel?), nicht unterhalten. Ein einziger gut gemachter Moment (der Federstrich) prägt mehr als zehn Effekte.

---

## 13. Neue Funktionen (Etappe 3)

### Kassenbon scannen
1. Nach „Fertig“ im Einkaufsmodus oder in „Mehr“: Foto vom Bon.
2. Workers AI (Bild → Text, wie beim Rezept-Scan) liest die Positionen: Name, Menge, Preis. Kosten etwa wie ein Rezept-Scan, das zählt ins Tagesbudget.
3. Kiepe ordnet die Positionen den Artikeln zu. Das nutzt die vorhandene Erkennung mit Synonymen: Bon-Kürzel wie „H-MILCH 1,5%“ werden zu Milch. Unsichere Zuordnungen fragt Kiepe kurz in einem Blatt ab.
4. **Ergebnis:**
   - noch offene Artikel werden abgehakt;
   - Preise werden pro Artikel und Laden gespeichert (neue Tabelle `prices`);
   - die Statistik zeigt Ausgaben und Preisentwicklung („Butter +18 % seit März“).
5. **Warum:** Kaum eine Einkaufs-App macht das. Es spart das Abtippen von Preisen und macht die Budget-Funktion erst wirklich nützlich.

### „Was kann ich kochen?“
1. In der Eingabeleiste „Was kann ich kochen?“ oder als Filter in Rezepte.
2. **Für jedes Rezept:** Anteil der Zutaten, die im Vorrat oder auf der Liste (als gekauft) sind. Grundzutaten zählen als vorhanden.
3. **Sortiert nach Anteil**, Anzeige „Dir fehlt nur Sahne“ bzw. „Alles da“.
4. **Warum:** Die häufigste Frage in der Küche, und die Daten dafür hat Kiepe schon.

### Woche mit KI planen
1. Im Plan „Woche vorschlagen“.
2. Kiepe schickt eine kurze, anonyme Zusammenfassung an Workers AI: Rezepttitel mit Hauptzutaten, Zeiten und Bewertungen, dazu Wünsche wie „2× vegetarisch, unter der Woche schnell“.
3. Die KI wählt nur aus der eigenen Sammlung aus. Kiepe prüft, dass es die Rezepte gibt. So erfindet sie nichts.
4. **Vorschau der Woche:** Einzelne Tage lassen sich tauschen, „Übernehmen“ trägt ein, „Auf die Liste“ kauft alles.
5. **Warum KI hier und nicht beim Satz auf „Heute“:** Abwägen von Abwechslung und Vorlieben über eine ganze Woche ist eine echte Ermessensfrage. Fakten zusammenfassen ist keine.

### Saisonkalender
- Eine Datei mit Monaten pro Zutat (`data/seasons.txt`, aus den Zutatenbildern).
- „Jetzt gut: Kürbis, Grünkohl, Rosenkohl“ als kleine Zeile in Rezepte, als Filter „Saison“ und als Faktor bei Vorschlägen.

### Reste-Ideen
- Im Vorrat bei „wenig“ oder nach dem Kochen: „Halber Becher Sahne übrig?“
- Drei Rezepte aus der Sammlung, die die Zutat nutzen, sortiert wie „Was kann ich kochen?“.

---

## 14. Einstieg, Sicherheit und Pflege (Etappe 4)

**Einstieg in drei Schritten** für neue Konten:
1. Name.
2. Haushalt: allein, mit anderen (Einladungslink oder QR) oder später.
3. Erste Liste mit fünf typischen Artikeln vorbelegt, die man direkt abhaken kann. So lernt man den Federstrich ohne Anleitung.

Danach erklärt sich Neues beim ersten Mal selbst: ein kurzer Hinweis an Ort und Stelle („Lang drücken für Details“), der nach einmal Benutzen verschwindet.

**Leere Zustände:** ein Satz, eine Aktion, ein freigestelltes Foto (zum Beispiel ein leerer Weidenkorb). Keine Comic-Illustrationen.

**Tägliche Sicherung:**
- **Ablauf:** Der tägliche Cron schreibt eine JSON-Sicherung nach R2 (wie der Datenexport), sofern R2 eingerichtet ist. 14 Tage und 8 Wochen werden aufbewahrt.
- **Wiederherstellen:** in Verwaltung → Datenbank. Dabei wird gezeigt, was ersetzt wird, und ein Rückgängig-Punkt angelegt.

**Fehlerübersicht für Admins:**
- **Was erfasst wird:** Fehlgeschlagene Importe, KI-Fehler, D1-Sparmodus und E-Mail-Fehler landen in einer kleinen Tabelle, gedrosselt, damit sie D1 nicht belastet.
- **Ansicht:** Verwaltung → Fehler zeigt „Heute 3 Importe fehlgeschlagen (Instagram blockiert)“ mit Zeit und Ursache.
- **Warum:** Damit du nie wieder im Dunkeln suchst, wie heute bei den KI-Bildern.

---

## 15. Was mit Bestehendem passiert

| Heute | Danach |
|---|---|
| Designs Kiepe, Apple, Klar, Markt | „Kiepe“ ist das neue Design. Die anderen bleiben nur, wenn sie sich ohne Bruch an die Räume anpassen lassen; sonst werden sie entfernt (mit Hinweis in den Einstellungen). |
| Farbige Kacheln | ersetzt durch Regal (Fotos) bzw. Zeilen |
| Symbolleiste der Liste | „Teilen“, „Mehr“, Umschalter |
| Start in der Liste | Start auf „Heute“. Einstellbar: „Beim Öffnen: Heute / zuletzt geöffnete Liste“. |
| Karten, Statistik, Einstellungen in „Mehr“ | im Profil-Blatt auf „Heute“, Kundenkarte zusätzlich im Einkaufsmodus |
| Alle Funktionen, Daten, API, MCP, Home Assistant | unverändert. Der Umbau betrifft nur die Oberfläche. |

## 16. Reihenfolge und wie die Qualität gesichert wird

1. **Etappe 1, Look und Gefühl:**
   - Farben, Schriften und Raster nach `DESIGN.md`;
   - Regal und Zeilen, Federstrich, Bewegung;
   - Navigation mit vier Bereichen;
   - Buchseite fürs Rezept, Herd für den Kochmodus;
   - PDF und öffentliche Seite angleichen.
2. **Etappe 2, neue Bildschirme:** „Heute“ mit Notiz und Mise en place, Eingabeleiste für alles, Einkaufsmodus, Plan neu, Import-Ansicht, Bücherregal.
3. **Etappe 3, neue Funktionen:** Kassenbon, „Was kann ich kochen?“, Woche mit KI, Saison, Reste.
4. **Etappe 4, Pflege:** Einstieg, Sicherung, Fehlerübersicht, offene Kleinigkeiten.

**Für jede Etappe gilt:**
- Ein eigener PR mit Screenshots hell, dunkel und mobil.
- Eine Bewertung nach den sechs Hallmark-Achsen (unter 4 wird überarbeitet).
- Die Prüfliste aus `DESIGN.md`.
- Alle Tests grün.

Arbeiten Agenten mit, bekommen sie `DESIGN.md` und den jeweiligen Abschnitt dieses Dokuments als feste Vorgabe. Ich prüfe jedes Ergebnis selbst per Screenshot, bevor es in einen PR geht.
