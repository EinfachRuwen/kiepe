# Zutatenbilder für Kiepe: Stil und Prompt

## Stilempfehlung

Deine Idee ist gut: **realistisches Studiofoto, freigestellt**. Ein paar Präzisierungen, damit 2000 Bilder wie aus einem Guss wirken (ähnlich den Zutatenfotos bei HelloFresh, Kitchen Stories oder Cookidoo):

- **Transparenter Hintergrund statt Weiß.** Kiepe hat einen Dunkelmodus und mehrere Designs. Weiße Kästchen sähen dort wie Fremdkörper aus. Am zuverlässigsten: auf reinem Weiß erzeugen und dann freistellen (Modelle mit `background: transparent` wie gpt-image können es direkt).
- **Ein fester Blickwinkel:** leicht von oben (etwa 30°), Licht weich von links oben. **Kein Schatten im Bild:** Beim Freistellen bleibt er sonst als weiß-graue Fläche stehen, die im Dunkelmodus auffällt. Kiepe legt selbst einen einheitlichen, weichen Schatten per CSS darunter.
- **Prüfen:** Jedes Bild einmal auf dunklem Hintergrund ansehen. Weiße Ränder oder Flecken neben dem Motiv sind Reste des Hintergrunds.
- **Rohe, eingekaufte Form**, nicht das fertige Gericht. Ein bis drei Stück, eins ggf. aufgeschnitten. Pulver und Gewürze als kleines Häufchen, Flüssigkeiten in schlichtem Glas oder Schälchen, Saucen im kleinen Keramikschälchen.
- **Keine Verpackungen, Marken, Etiketten, Text, Hände, Bretter, Teller-Deko.**
- **Format:** 1024 × 1024, Motiv füllt etwa 75 % der Fläche, mittig, gleiche Größenwirkung (ein Pfefferkorn-Häufchen so groß wie ein Kohlkopf: Bilder werden in der App klein und einheitlich gezeigt).
- **Farbe natürlich und frisch**, leicht gesättigt, kein Filter-Look.
- Ablage: Dateiname = Spalte `dateiname` (z. B. `onion.png`), PNG mit Alphakanal. Kiepe macht daraus beim Einbauen WebP in 256 und 512 px.

## Dateien

- `zutaten-bilder.csv`: eine Zeile pro Bild (`nr, id, dateiname, name_de, name_en, bereich, motiv_en`). **Nur diese Datei ans Bildmodell geben.**
- `zutaten-synonyme.csv`: nur zur Info, welche Begriffe später auf welches Bild zeigen (nicht ans Bildmodell geben, Synonyme lenken es nur ab).

Die Synonyme bleiben bewusst draußen: Das Bildmodell braucht pro Bild genau ein eindeutiges Motiv. Die Erkennung („2 Zehen Knofi“ → `garlic`) baue ich danach in Kiepe ein, aus `data/ingredients/*.txt`.

## Prompt für das andere KI-Modell

Kopieren, CSV anhängen (bei vielen Bildern in Blöcken à 50–100 Zeilen):

```
Du erzeugst Produktfotos von Lebensmitteln für eine Koch-App. Im Anhang ist eine CSV-Datei mit den Spalten
nr, id, dateiname, name_de, name_en, bereich, motiv_en. Erzeuge für JEDE Zeile genau ein Bild und speichere es
unter dem Namen aus der Spalte "dateiname".

Was zu sehen ist: genau das, was in "motiv_en" steht (name_en und name_de helfen bei der Einordnung).

Stil, für alle Bilder identisch:
- Fotorealistisches Studio-Produktfoto, wie für ein hochwertiges Kochbuch oder eine Kochbox.
- Hintergrund vollständig transparent (PNG mit Alphakanal). Falls das nicht geht: reines Weiß #FFFFFF ohne Verlauf.
- Kamera leicht von oben, etwa 30 Grad, mittig, Motiv füllt etwa 75 % des quadratischen Bildes, ringsum etwas Rand.
- Weiches, helles Studiolicht von links oben. KEIN Schatten, kein Bodenschatten, keine Spiegelung: das Motiv schwebt frei.
- Saubere, weiche Kanten ohne weißen Saum (Antialiasing gegen Transparenz, nicht gegen Weiß).
- Natürliche, frische Farben, scharf, hohe Detailtreue, appetitlich.
- Lebensmittel in roher, eingekaufter Form. Pulver/Gewürze/Körner als kleines Häufchen, Flüssigkeiten in schlichtem
  Klarglas oder kleinem weißen Schälchen, Saucen/Pasten in einem kleinen weißen Keramikschälchen.
- Verboten: Verpackungen, Marken, Etiketten, Schrift, Wasserzeichen, Hände, Menschen, Schneidebretter, Tischflächen,
  Dekoration, Besteck, zusätzliche Zutaten, die nicht im Motiv stehen.
- Format 1024 x 1024 Pixel, PNG.

Einheitlichkeit ist wichtiger als Kreativität: Alle Bilder sollen nebeneinander wie eine Serie aus demselben Fotostudio
aussehen (gleiche Perspektive, gleiches Licht, gleiche Größenwirkung).

Gib nach jedem Block eine kurze Liste der erzeugten Dateinamen zurück und nenne Zeilen, die du nicht umsetzen konntest.
```

Tipp: Erst 20 gemischte Zeilen testen (Gemüse, Gewürz, Flüssigkeit, Fleisch, Käse), Ergebnis prüfen, ggf. den Stilteil nachschärfen, dann den Rest.
