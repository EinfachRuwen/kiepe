import { getLang } from '../i18n';

const de = {
  title: 'Bons', add: 'Bon hinzufügen', search: 'Suchen: Händler, Artikel, Notiz …', all: 'Alle', groceries: 'Lebensmittel', other: 'Sonstiges', warranty: 'Mit Frist',
  emptyT: 'Noch keine Bons', empty: 'Fotografiere einen Kassenbon oder lade ein PDF hoch. Lebensmittel-Bons zählen auch in Statistik und Preisen, alles andere landet nur hier, mit Umtausch- und Garantiefrist.',
  none: 'Nichts gefunden.', more: 'Mehr laden', lines: '{n} Positionen', month: 'Dieser Monat', year: '12 Monate', merchants: 'Nach Händler',
  merchant: 'Händler', date: 'Datum', total: 'Betrag (€)', kind: 'Art', returnUntil: 'Umtausch bis', warrantyUntil: 'Garantie bis', note: 'Notiz',
  read: 'Mit Kiepe-KI lesen (Positionen, Händler, Datum)', readHint: 'Ohne KI: nur ablegen. Positionen kann später ein KI-Assistent über MCP eintragen.',
  save: 'Speichern', saved: 'Bon gespeichert', dupe: 'Diesen Bon gibt es schon', del: 'Bon löschen', delAsk: 'Diesen Bon samt Original löschen? Bei Lebensmitteln verschwinden auch Preise und Einkauf aus der Statistik.',
  deleted: 'Bon gelöscht', original: 'Original öffnen', items: 'Positionen', noItems: 'Keine Positionen erfasst.', csv: 'CSV exportieren', zip: 'Originale als ZIP',
  zipNone: 'Keine Originale vorhanden', zipBusy: 'Packe {n} Dateien …', tooBig: 'Die Datei ist zu groß (höchstens {mb} MB).', retDays: 'Umtausch noch {n} Tage', warrUntil: 'Garantie bis {d}',
  expired: 'abgelaufen', attach: 'Foto oder PDF anhängen', pdfRead: 'Aus dem PDF gelesen: {n} Positionen (ohne KI).', fromPdf: 'Positionen aus dem PDF lesen', fromPdfNone: 'Im PDF steht kein lesbarer Text (eingescannt?).', pdf: 'PDF', w2: '+2 Jahre', groceriesHint: 'zählt in Statistik und Preisen',
};
const en: typeof de = {
  title: 'Receipts', add: 'Add receipt', search: 'Search: store, item, note …', all: 'All', groceries: 'Groceries', other: 'Other', warranty: 'With deadline',
  emptyT: 'No receipts yet', empty: 'Photograph a receipt or upload a PDF. Grocery receipts also count in statistics and prices; everything else lives here, with return and warranty deadlines.',
  none: 'Nothing found.', more: 'Load more', lines: '{n} lines', month: 'This month', year: '12 months', merchants: 'By store',
  merchant: 'Store', date: 'Date', total: 'Amount (€)', kind: 'Type', returnUntil: 'Return until', warrantyUntil: 'Warranty until', note: 'Note',
  read: 'Read with Kiepe AI (lines, store, date)', readHint: 'Without AI: just file it. An AI assistant can add the lines later via MCP.',
  save: 'Save', saved: 'Receipt saved', dupe: 'This receipt already exists', del: 'Delete receipt', delAsk: 'Delete this receipt and its original? For groceries, prices and the trip leave the statistics too.',
  deleted: 'Receipt deleted', original: 'Open original', items: 'Lines', noItems: 'No lines recorded.', csv: 'Export CSV', zip: 'Originals as ZIP',
  zipNone: 'No originals stored', zipBusy: 'Packing {n} files …', tooBig: 'File too large (max {mb} MB).', retDays: 'Return: {n} days left', warrUntil: 'Warranty until {d}',
  expired: 'expired', attach: 'Attach photo or PDF', pdfRead: 'Read from the PDF: {n} lines (no AI).', fromPdf: 'Read lines from the PDF', fromPdfNone: 'The PDF has no readable text (scanned?).', pdf: 'PDF', w2: '+2 years', groceriesHint: 'counts in statistics and prices',
};
export type BonsKey = keyof typeof de;
export const bt = (k: BonsKey, v?: Record<string, string | number>) => { let s: string = (getLang() === 'en' ? en : de)[k]; for (const [a, b] of Object.entries(v ?? {})) s = s.replaceAll(`{${a}}`, String(b)); return s; };
