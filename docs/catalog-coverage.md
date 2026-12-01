# Katalog-Abdeckung

Stand: Dezember 2026 · erzeugt mit `npm run catalog:build`

| Kennzahl | Wert |
|---|---|
| Artikel gesamt | **1578** |
| Bereiche | 26 |
| Synonyme / Schreibvarianten / Dialektformen | 1981 |
| Verschiedene Artikel-Icons | 352 (+ 511 zusätzliche Icons in der Icon-Auswahl) |

## Abgleich mit einem Referenzkatalog

Als Checkliste diente die öffentliche Liste der Artikelnamen eines verbreiteten deutschsprachigen
Einkaufslisten-Dienstes (Sprachdateien de-DE und en-US). Verwendet wurden **nur die generischen Artikelnamen**
als Prüfliste; es wurden keine Icons, Grafiken oder Texte übernommen. Kategorie- und Oberflächenbegriffe
(z. B. „Obst & Gemüse“, „Zuletzt verwendet“) wurden nicht als Artikel gezählt.

| Prüfliste | Artikel | in Kiepe gefunden | Abdeckung |
|---|---|---|---|
| Deutsch (de-DE), Anzeigenamen | 353 | 353 | **100 %** |
| Deutsch, alternative Schlüsselnamen (u. a. Schweizer Formen wie „Müesli“) | alle | alle | **100 %** |
| Englisch (en-US), Artikelnamen | 363 | 363 | **100 %** |

Ein Artikel gilt als gefunden, wenn sein Name nach Normalisierung (Kleinschreibung, Umlaute/ß, Akzente,
Satzzeichen) einem Kiepe-Artikelnamen oder -Synonym entspricht.

## Bereiche

| Bereich | Artikel |
|---|---|
| Obst & Gemüse | 175 |
| Brot & Gebäck | 71 |
| Milch, Käse & Eier | 86 |
| Fleisch, Wurst & Fisch | 110 |
| Tiefkühl & Fertiggerichte | 65 |
| Nudeln, Reis & Konserven | 92 |
| Backen, Gewürze & Saucen | 127 |
| Frühstück & Aufstriche | 32 |
| Süßes & Snacks | 57 |
| Getränke (inkl. Kaffee & Tee) | 58 |
| Bier, Wein & Spirituosen | 48 |
| Drogerie & Körperpflege | 78 |
| Apotheke & Gesundheit | 44 |
| Haushalt & Reinigung | 102 |
| Küche & Wohnen | 51 |
| Baby & Kind | 39 |
| Tierbedarf | 23 |
| Baumarkt & Werkzeug | 69 |
| Garten & Balkon | 44 |
| Büro & Schule | 54 |
| Elektronik & Technik | 36 |
| Kleidung & Textilien | 38 |
| Party & Geschenke | 21 |
| Auto & Fahrrad | 16 |
| Sport, Freizeit & Reise | 26 |
| Erledigungen | 16 |

## Katalog erweitern

- Dauerhaft für alle Installationen: Zeile in `data/catalog.txt` ergänzen (`Deutsch|English|icon|Synonym;Synonym`),
  dann `npm run catalog:build && npm run icons:build`.
- Nur für deine Instanz: im Admin-Bereich unter **Verwaltung → Katalog**.
