# Bon-Ablage

Unter **/bons** (Profil, Mehr-Menü der Liste, Statistik → „Alle Bons“) liegen alle Kassenbons und Rechnungen:
Foto oder PDF als Original, Händler, Datum, Betrag, Positionen, Umtausch- und Garantiefrist, Notiz.

- **Lebensmittel** zählen zusätzlich in Statistik, Preisen, „bald wieder fällig“ und Ladenvergleich.
- **Sonstiges** (Drogerie-Nonfood, Elektronik, Kleidung …) liegt nur in der Ablage.
- Erinnerung per Push: 3 Tage vor Ende des Umtauschs, 30 Tage vor Ende der Garantie.
- Export: CSV (eine Zeile je Position, Semikolon und Dezimalkomma) und ZIP aller Originale.
- Ohne R2 liegen Originale in D1: höchstens ca. 1,2 MB je Datei (Fotos werden in der App verkleinert). Mit R2 (`PHOTOS`) bis 10 MB.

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

### Andere Händler-Apps (Kaufland, dm …)

Ob und wie eine Händler-App digitale Bons herausgibt, ändert sich und ist hier nicht geprüft. Was immer geht:
Bon in der App als PDF/Bild **teilen** oder per Mail schicken lassen und dann in Kiepe hochladen oder
einem Assistenten mit dem Prompt `bons_ablegen` geben.
