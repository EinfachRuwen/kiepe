# Artikel, Produkte, Bon-Zeilen: wer meint was?

Konzept für die Zuordnung zwischen dem, was man **aufschreibt** („Wasser“), dem, was man **kauft** („Saskia Mineralwasser Medium 1,5 l“), und dem, was auf dem **Bon** steht („MIN.WASSER MED.1,5L“). Betrifft Bon-Übernahme, Preise, „Bald wieder nötig“, Statistik und MCP.

## 1. Das Problem

Kiepe kennt heute für alles genau **einen Namen**. Dieser eine Name muss drei verschiedene Dinge sein:

| Ebene | Beispiel | Wer erzeugt sie | Wie stabil |
|---|---|---|---|
| **Bon-Zeile** | `RÜGENW.VEG.SPICK.GRILL` | Kasse des Händlers | sehr stabil (gleicher Laden, gleicher Text) |
| **Produkt** | „Rügenwalder Mühle Veganer Spicker Grillgemüse“ | KI oder Mensch, der den Bon liest | wackelig: jede KI schreibt es anders |
| **Artikel** | „Aufschnitt“ | die Person, die die Liste schreibt | stabil, aber persönlich |

Was daraus heute folgt:

1. **Der Name wird beim Speichern eingebrannt.** `purchases.name` und `prices.name` bekommen den Namen, den die Bon-KI gerade erfunden hat. Ändert man später seine Meinung, gibt es nichts, das man umhängen könnte. Jede Schreibvariante („Vollkorn-Sandwichtoast“, „Vollkorn Sandwich Toast“) wird ein eigenes Ding mit eigenem Rhythmus.
2. **Die Liste spricht eine andere Sprache als der Bon.** Auf der Liste stehen ein paar Dutzend Wörter, im Kaufverlauf über tausend Produktnamen. Die Brücke zwischen beiden ist heute nur der Katalog.
3. **Der Katalog ist als Brücke ungeeignet.** `matcher.best(…, 0.8)` nimmt Wort-Treffer mit 0,8 an. Damit wird „Stapelchips Paprika“ zu *Paprika*, „Erdbeer-Konfitüre“ zu *Erdbeeren*, „Shampoo Apfel“ zu *Äpfel* und „Nuss-Nougat-Creme“ zu *Salbe* (über das Wort „Creme“). Im Deutschen trägt das **letzte** Glied die Bedeutung (Konfitüre, Chips), Wort-Treffer erwischen aber oft das erste. Der Nachkauf-Rhythmus von „Paprika“ enthält dann Chips, und der Preis von „Paprika“ kann der Chipspreis sein.
4. **Was kein Produkt ist, wird wie eins behandelt.** „Lidl Plus Rabatt“, „Preisvorteil“, „Aktionsrabatt“, „Pfand 0,25“, „Pfandrückgabe“, „Leergut“, „Kaufland Card Rabatt“, Tragetaschen: Das ist in echten Daten rund ein Fünftel aller Bon-Zeilen. Weil sie bei jedem Einkauf vorkommen, haben sie den **regelmäßigsten Rhythmus von allen** und landen ganz oben in „Bald wieder nötig“. Gleichzeitig fehlt der Rabatt am Produkt: Gespeichert wird der Preis vor Rabatt.
   - `recordGroceries` (`worker/bons.ts`) filtert nichts; `POST /api/receipts` nimmt negative Zeilen an; `apply_receipt` (MCP) macht aus −0,50 € per `Math.max(1, …)` einen Kauf für 1 Cent.
5. **Der Rohtext geht verloren.** `receipt_lines.name` speichert den schon „verschönerten“ Namen. Ausgerechnet der stabile Schlüssel (Laden + Bon-Text) wird weggeworfen.
6. **Kleinkram mit Wirkung:** Listennamen mit Notizen („Backpapier (nur falls keins mehr da)“, „Supermarkt: Daim“) werden zu eigenen Artikeln. „Bald wieder nötig“ zeigt den letzten Kaufnamen, und „+“ legt genau diesen Produktnamen auf die Liste.

Kurz: **Es fehlt eine Ebene.** Kiepe braucht „Produkt“ und „Artikel“ als zwei getrennte Dinge mit einer Zuordnung dazwischen, die man jederzeit ändern kann und die rückwirkend gilt.

## 2. Das Modell: drei Ebenen, zwei Zuordnungen

```
Bon-Zeile ──(Alias: Laden + Bon-Text)──▶ Produkt ──(gehört zu)──▶ Artikel ◀── Listeneintrag
 Beweis, unveränderlich                  was im Regal steht        dein Wort
```

- **Artikel** = dein Wort: „Wasser“, „Aufschnitt“, „Nutella“. Pro Haushalt (sonst pro Person). Optional mit Katalog-ID, aber nur für Icon und Bereich, **nicht** als Identität. Ein Artikel hat beliebig viele Produkte.
- **Produkt** = ein konkretes Ding im Regal: sauberer Name, optional Marke, Packungsgröße (für €/kg, €/l), Läden, in denen es vorkam. Jedes Produkt gehört zu **höchstens einem** Artikel (oder noch keinem).
- **Alias** = (Laden oder Händler, normalisierter Bon-Text) → Produkt. Deterministisch: derselbe Text im selben Laden ist dasselbe Produkt. Nach ein paar Wochen sind fast alle Zeilen eines Bons schon bekannt, ganz ohne KI.
- **Bon-Zeile** bekommt eine **Art**: `product`, `discount`, `deposit`, `deposit_return`, `bag`, `fee`. Nur `product` zählt als Kauf. Rabatte werden der Zeile darüber abgezogen (`net_cents`), Pfand wird eigens gezählt.

Der entscheidende Punkt: **Käufe speichern `product_id` (und bei Abhaken ohne Bon nur `article_id`), nie den Artikelnamen.** Der Artikel wird beim Lesen über das Produkt aufgelöst. Hängt man „Saskia Medium“ von „Mineralwasser“ zu „Wasser“ um, stimmen sofort der ganze Verlauf, alle Preise und der Nachkauf-Rhythmus, rückwirkend, ohne Umschreiben.

### Tabellen (Entwurf)

```sql
CREATE TABLE articles (            -- „Meine Artikel“: dein Wort
  id TEXT PRIMARY KEY, owner_id TEXT NOT NULL,   -- Haushalt-ID oder Person
  name TEXT NOT NULL, norm TEXT NOT NULL,        -- „Wasser“, „wasser“
  catalog_id TEXT, icon TEXT, category TEXT,     -- nur Darstellung
  created_at INTEGER NOT NULL, UNIQUE (owner_id, norm));
CREATE TABLE products (
  id TEXT PRIMARY KEY, owner_id TEXT NOT NULL,
  name TEXT NOT NULL, brand TEXT, size_text TEXT, size_qty REAL, size_unit TEXT,  -- „1,5 l“ → 1.5, 'l'
  article_id TEXT REFERENCES articles(id) ON DELETE SET NULL,
  article_source TEXT,               -- list_match | confirmed | elimination | catalog | ai | manual
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
CREATE TABLE product_aliases (
  owner_id TEXT NOT NULL, store_key TEXT NOT NULL,   -- Laden-ID oder normalisierter Händler
  text_norm TEXT NOT NULL, product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  PRIMARY KEY (owner_id, store_key, text_norm));
ALTER TABLE receipt_lines ADD COLUMN raw_text TEXT;     -- genau wie auf dem Bon
ALTER TABLE receipt_lines ADD COLUMN kind TEXT NOT NULL DEFAULT 'product';
ALTER TABLE receipt_lines ADD COLUMN net_cents INTEGER; -- nach Rabatten
ALTER TABLE receipt_lines ADD COLUMN product_id TEXT;
ALTER TABLE purchases ADD COLUMN product_id TEXT;
ALTER TABLE purchases ADD COLUMN article_id TEXT;
ALTER TABLE list_items ADD COLUMN article_id TEXT;
```

`learned_terms` (gelernte Eingabe → Katalog) bleibt für die Erkennung beim Tippen; Artikel ersetzen sie nicht, sondern sind das Ziel, auf das eine Eingabe zeigt.

## 3. Wie Zuordnungen entstehen (billigste Quelle zuerst)

Ziel: Die Person soll fast nie gefragt werden, und wenn, dann nur mit einem Tipp und nur einmal pro Produkt.

1. **Bekannter Alias** → Produkt → Artikel. Kein Aufwand, kein Fehler. Deckt nach wenigen Wochen den Großteil ab, weil man im selben Laden immer wieder dasselbe kauft.
2. **Abgleich mit der Liste** (gibt es schon: `matchReceipt`). Neu: Ein sicherer Treffer oder ein bestätigter unsicherer Treffer **schreibt die Zuordnung** Produkt → Artikel des Listeneintrags. Das ist das stärkste Signal überhaupt: Die Person hat „Wasser“ aufgeschrieben und Saskia Medium gekauft. Heute wird dieses Wissen nach dem Abhaken weggeworfen.
3. **Ausschlussverfahren nach dem Einkauf.** Nach dem Bon bleiben oft offene Listeneinträge *und* unbekannte Bon-Zeilen übrig. Kiepe zeigt nur diese Reste, nach Bereich vorsortiert, als Paare zum Antippen:
   > Auf der Liste stand noch **Aufschnitt** und **Nutella**. Auf dem Bon war neu: *Rügenwalder Spicker Grillgemüse*, *Nusskati*. Gehört das zusammen?

   Sehr treffsicher, weil die Person genau diese Wörter gerade aufgeschrieben hat. Ein Tipp hakt ab *und* lernt.
4. **Katalog nur streng.** Nur exakte, Synonym- und Plural-Treffer auf das **Kopfwort** (letztes Glied: „Erdbeer-Konfitüre“ → Konfitüre) dürfen einen Vorschlag machen, und auch der wird nur übernommen, wenn es einen Artikel mit dieser Katalog-ID schon gibt. Wort-Treffer (0,8) machen nie eine Identität.
5. **KI-Assistent (MCP).** Kiepe gibt dem Assistenten den **Wortschatz** des Haushalts mit (Artikel und je zwei, drei Beispielprodukte). Der Assistent liefert pro Zeile `text` (unverändert vom Bon), `product` (sauberer Name) und `article` (ein Wort aus dem Wortschatz oder ein neues). So schreibt die KI nicht mehr „Mineralwasser medium“ in die Statistik, sondern hängt das Produkt an „Wasser“.
6. **Rest: Zuordnen-Eingang.** Was dann noch offen ist, sammelt sich in einem Eingang, sortiert nach Bedeutung (Anzahl Käufe × Aktualität). Einmalige Käufe stören dort nicht, sie sind für den Nachkauf egal. Ein Produkt ohne Artikel funktioniert trotzdem (es zählt vorläufig als eigener Artikel), nichts blockiert.

Jede Zuordnung merkt sich ihre Quelle (`article_source`). Eine von Hand bestätigte wird nie automatisch überschrieben.

## 4. Was wo angezeigt wird

| Ort | zeigt | Beispiel |
|---|---|---|
| **Liste** | immer den Artikel, darunter im Einkaufsmodus das übliche Produkt im Laden der Liste | **Nutella** · bei Lidl meist Nusskati, 1,49 € |
| **Bald wieder nötig** | Artikel, Rhythmus über alle seine Produkte | **Wasser** · zuletzt vor 6 Tagen, sonst etwa wöchentlich |
| **„+“ dort** | legt den Artikel auf die Liste, nicht das Produkt | „Wasser“ |
| **Preise** | je Artikel: letzter Preis je Laden, günstigstes Produkt, mit Packungsgröße €/l bzw. €/kg | Aufschnitt: 1,99 € (Spicker, Lidl) · 2,49 € (Kaufland) |
| **Artikel-Details** | alle Produkte des Artikels mit Preisen, umhängen, abtrennen | Wasser: Saskia Medium, Saskia Still |
| **Statistik** | Artikel, aufklappbar zu Produkten | |
| **Bons** | Produkte, Rohtext beim Antippen | |

Nebenbei fallen zwei Dinge ab, die es heute nicht gibt, weil Rabatte und Pfand als Produkte verloren gehen:

- **Gespart:** Summe aller Rabatte (z. B. „mit Lidl Plus dieses Jahr 48 € gespart“).
- **Pfandkonto:** bezahltes Pfand minus Pfandrückgabe = wie viel Pfand gerade zu Hause herumsteht.

Die Erklärtexte im Nachkauf werden menschlicher: statt „in den nächsten 3 Tagen zu 55 % fällig“ lieber „zuletzt vor 25 Tagen, sonst etwa alle 27“. Die Prozentzahl bleibt für MCP und Statistik.

## 5. Wie fein ist ein Artikel?

Das entscheidet die Person, nicht Kiepe. „Wasser“ kann still und medium umfassen; wer „Wasser still“ und „Wasser medium“ getrennt aufschreibt, bekommt zwei Artikel. Die Voreinstellung folgt dem, was man tatsächlich aufschreibt: Steht „Wasser“ auf der Liste und wird „Saskia Medium“ dafür gekauft, ist das die Zuordnung.

Bewusst **keine** Hierarchie (Artikel → Unterartikel). Flach mit vielen Produkten je Artikel reicht. Ein grober Artikel („Snacks“) ist erlaubt; sein Rhythmus ist dann eben der Rhythmus von „irgendwas Knabbern“, und das ist richtig so.

Haushalt: Zuordnungen gelten für den ganzen Haushalt (wie Listen und Kochbücher). „Nutella“ heißt für alle im Haushalt dieselbe Eigenmarke, und genau das hilft, wenn jemand anderes einkaufen geht.

## 6. Altbestand übernehmen

Einmalige Migration, in Stufen, jede für sich rückgängig zu machen:

1. **Nicht-Produkte erkennen:** Regeln (Rabatt, Preisvorteil, Coupon, Pfand, Leergut, Pfandrückgabe, Kundenkarte, Tragetasche, Summe, negative Beträge) → `kind`. Rabatte der Zeile darüber abziehen. Entsprechende `purchases` und `prices` entfernen.
2. **Produkte bilden:** je Händler und Name. Schreibvarianten zusammenlegen, wenn sie ohne Leerzeichen/Bindestrich gleich sind oder eine die Abkürzung der anderen ist („Freilandh.“ / „Freilandhaltung“). Unsichere Fälle nur vorschlagen.
3. **Artikel vorschlagen:** aus den Listeneinträgen (die echten Wörter der Person), `learned_terms`, strengem Katalogtreffer. Was ein Listeneintrag schon abdeckt, wird direkt zugeordnet (Quelle `catalog`, also überschreibbar).
4. **Eingang füllen:** Nur Produkte mit mindestens drei Käufen sind für den Nachkauf wichtig; das sind erfahrungsgemäß ein bis zwei Hundert, also eine Viertelstunde Antippen oder ein Durchgang mit dem eigenen KI-Assistenten.

Der Rohtext alter Bons ist verloren (siehe 1.5). Für den Altbestand ist der Alias deshalb (Händler, Produktname); neue Bons bekommen den echten Bon-Text.

## 7. MCP

- `apply_receipt`, `save_receipt`, `set_receipt_lines`: Zeilen mit `text` (unverändert), `product`, `article`. `clean_name` bleibt als Alias für `product`. Negative Zeilen sind erlaubt und werden als Rabatt/Pfandrückgabe verbucht, nicht auf 1 Cent geklemmt.
- `preview=true` liefert zusätzlich `vocabulary` (die Artikel des Haushalts) und pro Zeile, ob der Alias schon bekannt ist. Bekannte Zeilen muss die KI gar nicht mehr deuten.
- Neue Werkzeuge: `get_articles` (Wortschatz mit Beispielprodukten), `list_unassigned_products` (Eingang), `assign_products` (Produkte einem Artikel zuordnen, auch neu anlegen), `merge_articles`, `rename_article`.
- Neuer Prompt `produkte_zuordnen`: den Eingang mit der Person zusammen abarbeiten.

## 8. Reihenfolge

**Stand:** Etappen 0 bis 4 sind umgesetzt (in einem Schritt statt in mehreren PRs): Migration `0018_artikel_und_produkte.sql`, `shared/products.ts` (Zeilen einordnen, Rabatte verrechnen, strenger Katalog), `worker/products.ts` (Produkte, Artikel, Auflösung beim Lesen), `worker/products-backfill.ts` (Altbestand in Portionen, vor Auswertungen und täglich im Cron), `worker/routes/articles.ts`, die Seite „Meine Artikel“ (`/artikel`), die Frage „Gehört das zusammen?“ nach dem Bon, Produkt-Hinweise bei Preisen, Gespart und Pfandkonto in der Statistik sowie die MCP-Werkzeuge `get_articles`, `list_unassigned_products`, `assign_products`, `rename_article`, `merge_articles` und der Prompt `produkte_zuordnen`. Klammern in Listennamen landen nicht im Wort (`articleName`); der Listeneintrag selbst bleibt unverändert. Offen ist Etappe 5.

Die Etappen waren als eigene PRs gedacht, jede für sich schon eine Verbesserung.

0. **Sofort, ohne neues Modell:** Nicht-Produkte erkennen und aus Kaufverlauf, Preisen und Nachkauf heraushalten (auch rückwirkend), Rabatte verrechnen, negative Zeilen nicht mehr klemmen. Katalog-Treffer für Käufe nur noch streng (Kopfwort, kein Wort-Treffer). Listennamen: Klammern und „Supermarkt:“ in die Angabe statt in den Namen. Nachkauf zeigt bei Katalogtreffern den Katalognamen statt des letzten Bon-Namens.
1. **Datenmodell** (Tabellen oben), Rohtext ab sofort speichern, Migration Stufen 1 bis 3.
2. **Lernschleife:** Listen-Abgleich schreibt Zuordnungen, Ausschlussfrage nach dem Bon, Zuordnen-Eingang, Artikel-Details mit Produkten.
3. **Darstellung:** Nachkauf, Preise, Statistik auf Artikel-Ebene; übliches Produkt im Einkaufsmodus; Gespart und Pfandkonto.
4. **MCP** wie in Abschnitt 7.
5. **Später:** Grundpreise (€/kg, €/l) aus Packungsgrößen für echte Laden-Vergleiche je Artikel; „Wo ist Wasser am günstigsten?“.

## 9. Prüfsteine

- Hängt man ein Produkt um, ändern sich Nachkauf, Preise und Statistik sofort und rückwirkend.
- „Lidl Plus Rabatt“, „Pfand“, „Preisvorteil“ tauchen nirgends als Artikel auf; Summen der Bons bleiben trotzdem auf den Cent gleich.
- „Stapelchips Paprika“ zählt nicht bei „Paprika“.
- „+“ bei „Bald wieder nötig“ legt das Wort auf die Liste, das man selbst schreiben würde.
- Kein Bon wird schlechter erkannt als heute: Wer nichts zuordnet, sieht mindestens das heutige Verhalten.
