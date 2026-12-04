# Bon-Ablage

Unter **/bons** (Profil, Mehr-Menü der Liste, Statistik → „Alle Bons“) liegen alle Kassenbons und Rechnungen:
Foto oder PDF als Original, Händler, Datum, Betrag, Positionen, Umtausch- und Garantiefrist, Notiz.

- **Lebensmittel** zählen zusätzlich in Statistik, Preisen, „bald wieder fällig“ und Ladenvergleich.
- **Sonstiges** (Drogerie-Nonfood, Elektronik, Kleidung …) liegt nur in der Ablage.
- Erinnerung per Push: 3 Tage vor Ende des Umtauschs, 30 Tage vor Ende der Garantie.
- Export: CSV (eine Zeile je Position, Semikolon und Dezimalkomma) und ZIP aller Originale.
- Ohne R2 liegen Originale in D1: höchstens ca. 1,2 MB je Datei (Fotos werden in der App verkleinert). Mit R2 (`PHOTOS`) bis 10 MB.
  R2 einschalten: Bucket anlegen (z. B. `kiepe-photos`) und in `wrangler.jsonc` die Zeile
  `"r2_buckets": [{ "binding": "PHOTOS", "bucket_name": "kiepe-photos" }]` aktivieren. Bisherige Fotos bleiben in D1 lesbar.

## Lesen: Kiepe-KI oder eigener Assistent

- In der App: „Mit Kiepe-KI lesen“ (Workers AI, nur Fotos).
- Ohne Kiepe-KI: Bon nur ablegen. Ein KI-Assistent mit MCP-Zugang holt das Original mit `get_receipt` (`include_image: true`)
  und trägt die Positionen mit `set_receipt_lines` ein. Oder gleich `save_receipt` mit Foto und Positionen
  (Prompt `bons_ablegen`).

MCP-Werkzeuge: `save_receipt`, `search_receipts`, `get_receipt`, `update_receipt`, `set_receipt_lines`,
`get_receipt_summary`, `delete_receipt`; dazu `apply_receipt` (Bon aus einer Liste mit Abhaken, nimmt jetzt auch das Foto mit).

## Automatisch importieren (REST)

Token unter **Einstellungen → Integrationen → API & MCP** (Bereich `write`), dann:

```http
POST /api/receipts
Authorization: Bearer kp_…
Content-Type: application/json

{
  "merchant": "Lidl", "date": "2026-12-03", "totalCents": 2347, "kind": "groceries",
  "externalId": "lidl:2026120312345",
  "lines": [{ "name": "H-Milch 1,5%", "priceCents": 119, "quantity": 1 }],
  "file": "data:application/pdf;base64,JVBERi0…"
}
```

Alles außer den Angaben, die du hast, ist optional. `externalId` macht den Import wiederholbar: derselbe Bon
kommt nie doppelt an (Antwort `duplicate: true`). Weitere Endpunkte: `GET /api/receipts?q=&kind=&from=&to=`,
`PATCH /api/receipts/:id`, `PUT /api/receipts/:id/lines`, `GET /api/receipts/:id/file`, `GET /api/receipts/summary`,
`GET /api/receipts/export.csv`.

### Home Assistant (z. B. Lidl Plus)

Wenn eine Integration die digitalen Bons als Sensor/Attribut liefert, reicht ein `rest_command`:

```yaml
rest_command:
  kiepe_bon:
    url: https://DEINE-ADRESSE/api/receipts
    method: POST
    headers: { Authorization: !secret kiepe_token }
    content_type: application/json
    payload: >-
      {"merchant": "Lidl", "date": "{{ date }}", "totalCents": {{ (total * 100) | int }},
       "externalId": "lidl:{{ id }}", "lines": {{ lines | tojson }}}
```

Eine Automation ruft `rest_command.kiepe_bon` für jeden neuen Bon auf; die Felder hängen davon ab, was die
jeweilige Integration liefert.

### Digitale Bons als PDF (Kaufland, dm, Lidl, Rewe …)

Digitale Bons aus Händler-Apps sind PDFs mit Text. Kiepe liest daraus Händler, Datum, Summe und Positionen
**ohne KI** (`shared/receipt-text.ts`), beim Hochladen in der App und über `POST /api/receipts` mit `text`.

- **Android:** im Bon der Händler-App „Teilen“ → Kiepe. Die Datei öffnet sich direkt in der Bon-Ablage
  (installierte App nötig; einmal neu öffnen, damit das neue Teilen-Ziel bekannt ist).
- **iPhone:** PDF teilen → „In Dateien sichern“ → in Kiepe hochladen. Oder ein Kurzbefehl im Teilen-Menü:
  „Text aus PDF abrufen“ → „Inhalte von URL abrufen“ (POST `https://DEINE-ADRESSE/api/receipts`, Header
  `Authorization: Bearer kp_…`, JSON mit `text` = Text aus PDF; optional `file` = Base64 der Datei mit
  vorangestelltem `data:application/pdf;base64,`).
- Bons, die nur abgelegt wurden: in der Ablage „Positionen aus dem PDF lesen“.

### Kaufland automatisch

Die Kaufland-App hat keine offizielle Schnittstelle. Das Projekt
[kaufland-bons](https://github.com/PuzzleFoco/kaufland-bons) (Docker, inoffiziell) holt die digitalen Bons
täglich als PDF und JSON in einen Ordner (Login einmal mit 2FA; kann brechen, wenn Kaufland etwas ändert).
Diesen Ordner schiebt `scripts/bons-import.py` in Kiepe:

```sh
KIEPE_URL=https://DEINE-ADRESSE KIEPE_TOKEN=kp_… python3 scripts/bons-import.py /pfad/zu/receipts --max-mb 10
```

Die Kaufland-Bon-ID wird zur `externalId`, nichts kommt doppelt. Täglich nach dem Abruf per cron starten.
Das Skript passt für jeden Ordner mit Bon-PDFs (z. B. ein Sync-Ordner, in den du dm-eBons sicherst).

### dm

Für dm gibt es weder eine offizielle Schnittstelle noch ein bekanntes Abrufprojekt. eBons stehen in der
Mein-dm-App unter „Meine Markt-Einkäufe“ und im Browser unter account.dm.de, jeweils als PDF. Weg: teilen bzw.
herunterladen und wie oben in Kiepe geben.
