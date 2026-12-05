/**
 * Kurzbefehle (iPhone/iPad/Mac): reine Regeln für die Kurzbefehl-Schnittstelle /api/shortcut/*.
 * Die Kurzbefehle selbst bleiben schlank (siehe scripts/build-shortcuts.mjs); was geteilt wurde und was daraus
 * werden soll, entscheidet Kiepe hier. Ohne Datenbank, damit es sich gut testen lässt.
 */
import { SHORTCUT_ICONS, type ShortcutIcon } from './shortcut-icons';
import { parseRecipeText } from './recipe/textimport';
import { parseReceiptText } from './receipt-text';

export type ShareKind = 'recipe-url' | 'recipe-text' | 'recipe-image' | 'recipe-pdf' | 'receipt-pdf' | 'receipt-image' | 'items' | 'empty';
export type FileType = 'pdf' | 'image' | 'other';
export type ShareAs = 'auto' | 'recipe' | 'receipt' | 'items';

const URL_RE = /https?:\/\/[^\s<>"'„“”]+/i;

/** Erste Webadresse im Text, ohne angehängte Satzzeichen. */
export function firstUrl(s: string | null | undefined): string | null {
  const m = URL_RE.exec(s ?? '');
  return m ? m[0].replace(/[),.;:!?»]+$/, '') : null;
}

/** Dateityp an den ersten Bytes erkennen (Endung und Angabe des Geräts sind nicht verlässlich). */
export function sniffFile(bytes: Uint8Array): FileType {
  const b = (i: number) => bytes[i] ?? -1;
  if (b(0) === 0x25 && b(1) === 0x50 && b(2) === 0x44 && b(3) === 0x46) return 'pdf'; // %PDF
  if (b(0) === 0xff && b(1) === 0xd8) return 'image'; // JPEG
  if (b(0) === 0x89 && b(1) === 0x50 && b(2) === 0x4e && b(3) === 0x47) return 'image'; // PNG
  if (b(0) === 0x47 && b(1) === 0x49 && b(2) === 0x46) return 'image'; // GIF
  if (b(0) === 0x52 && b(1) === 0x49 && b(2) === 0x46 && b(3) === 0x46 && b(8) === 0x57 && b(9) === 0x45) return 'image'; // WEBP
  // HEIC/AVIF: ....ftypheic / ftypavif
  if (b(4) === 0x66 && b(5) === 0x74 && b(6) === 0x79 && b(7) === 0x70) return 'image';
  return 'other';
}

export function imageMime(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return 'image/jpeg';
  if (bytes[0] === 0x89 && bytes[1] === 0x50) return 'image/png';
  if (bytes[0] === 0x47 && bytes[1] === 0x49) return 'image/gif';
  if (bytes[0] === 0x52 && bytes[8] === 0x57) return 'image/webp';
  const brand = String.fromCharCode(...bytes.slice(8, 12));
  if (/avif/.test(brand)) return 'image/avif';
  return 'image/heic';
}

/** Wirkt der Text wie ein ganzes Rezept (Zutaten und Zubereitung) statt wie ein paar Einkaufsartikel? */
export function looksLikeRecipe(text: string): boolean {
  const t = text.trim();
  if (t.length < 60) return false;
  const lines = t.split('\n').filter((l) => l.trim());
  if (lines.length < 4) return false;
  const headings = /(^|\n)\s*#*\s*(zutaten|ingredients|zubereitung|anleitung|so geht'?s|instructions|directions|method)\b/i;
  const r = parseRecipeText(t);
  if (headings.test(t) && (r.ingredients.length >= 2 || r.steps.length >= 1)) return true;
  // ohne Überschriften: mehrere Zutaten mit Menge und mindestens ein ganzer Satz als Schritt
  return r.ingredients.length >= 3 && r.steps.length >= 1 && r.steps.some((s) => s.length > 40);
}

/** Wirkt der Text (z. B. aus einem PDF) wie ein Kassenbon? */
export function looksLikeReceipt(text: string): boolean {
  if (!text.trim()) return false;
  const p = parseReceiptText(text);
  if (p.lines.length >= 1 && (p.totalCents != null || p.merchant)) return true;
  return /\b(summe|zu zahlen|gesamtbetrag|mwst|ust\.?|bon[- ]?nr|kassenbon|rechnung|quittung|beleg)\b/i.test(text) && /\d+[.,]\d{2}/.test(text);
}

/**
 * Was soll aus dem Geteilten werden? Ein Link wird zum Rezept, ein Kassenbon zum Bon in der Ablage,
 * ein Rezepttext zum Rezept, alles andere zu Artikeln auf der Liste.
 */
export function detectShare(input: { text?: string | null; url?: string | null; fileType?: FileType | null; pdfText?: string | null; as?: ShareAs | null }): ShareKind {
  const as = input.as ?? 'auto';
  const text = (input.text ?? '').trim();
  const url = firstUrl(input.url) ?? firstUrl(text);
  if (input.fileType === 'pdf') {
    if (as === 'recipe') return 'recipe-pdf';
    if (as === 'receipt') return 'receipt-pdf';
    const pt = input.pdfText ?? '';
    if (looksLikeReceipt(pt)) return 'receipt-pdf';
    if (looksLikeRecipe(pt)) return 'recipe-pdf';
    return 'receipt-pdf'; // unbekanntes PDF: als Beleg ablegen, Original bleibt erhalten
  }
  if (input.fileType === 'image') return as === 'recipe' ? 'recipe-image' : 'receipt-image';
  if (as === 'items') return text ? 'items' : 'empty';
  if (as === 'receipt' && text) return 'items'; // Bon ohne Datei gibt es nicht; Text landet auf der Liste
  if (url && (as === 'recipe' || !looksLikeRecipe(text))) return 'recipe-url';
  if (text && (as === 'recipe' || looksLikeRecipe(text))) return 'recipe-text';
  return text ? 'items' : 'empty';
}

/** Anzeige eines Artikels in Auswahllisten: „Milch · 1 l“. */
export function itemLabel(i: { name: string; spec?: string | null }): string {
  return i.spec ? `${i.name} · ${i.spec}` : i.name;
}

/** Eindeutige Beschriftungen (Kurzbefehle wählen per Text aus): Doppelte bekommen „(2)“, „(3)“ … */
export function uniqueLabels(labels: string[]): string[] {
  const seen = new Map<string, number>();
  return labels.map((l) => {
    const n = (seen.get(l) ?? 0) + 1;
    seen.set(l, n);
    return n === 1 ? l : `${l} (${n})`;
  });
}

/** Auswahl aus einem Kurzbefehl (Text mit Zeilen, Liste oder einzelner Eintrag) → Liste von Beschriftungen. */
export function splitChoices(v: unknown): string[] {
  const arr = Array.isArray(v) ? v.map(String) : typeof v === 'string' ? v.split('\n') : [];
  return arr.map((s) => s.trim()).filter(Boolean);
}

const SLOT_DE: Record<string, string> = { breakfast: 'Frühstück', lunch: 'Mittag', dinner: 'Abend', snack: 'Snack' };
const WD_DE = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
const WD_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** Essensplan als lesbarer Text, ein Tag pro Zeile: „Mo 8.12.  Abend: Linsensuppe“. */
export function weekText(entries: Array<{ day: string; slot: string; title: string }>, from: string, days = 7, lang: 'de' | 'en' = 'de'): string {
  const start = Date.parse(from + 'T00:00:00Z');
  const out: string[] = [];
  for (let i = 0; i < days; i++) {
    const d = new Date(start + i * 864e5);
    const ymd = d.toISOString().slice(0, 10);
    const label = lang === 'de' ? `${WD_DE[d.getUTCDay()]} ${d.getUTCDate()}.${d.getUTCMonth() + 1}.` : `${WD_EN[d.getUTCDay()]} ${d.getUTCMonth() + 1}/${d.getUTCDate()}`;
    const meals = entries.filter((e) => e.day === ymd);
    const what = meals.length
      ? meals.map((m) => (meals.length > 1 || m.slot !== 'dinner' ? `${lang === 'de' ? SLOT_DE[m.slot] ?? m.slot : m.slot}: ${m.title}` : m.title)).join(' · ')
      : '–';
    out.push(`${label}  ${what}`);
  }
  return out.join('\n');
}

/** Gültiges Datum JJJJ-MM-TT oder heute (UTC). */
export function dayOr(s: unknown, fallback = new Date().toISOString().slice(0, 10)): string {
  return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : fallback;
}

export const addDays = (day: string, n: number) => new Date(Date.parse(day + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);

/**
 * Einrichtungs-Code, den die Kiepe-Seite an den Kurzbefehl übergibt (als Eingabe über shortcuts://run-shortcut
 * oder über die Zwischenablage). Der Kurzbefehl speichert ihn unverändert als Datei und liest daraus url und token.
 */
export function setupCode(url: string, token: string): string {
  return JSON.stringify({ kiepe: 'setup', url: url.replace(/\/+$/, ''), token });
}

/** Version der Kurzbefehle; steigt, wenn sich die Dateien ändern (Kiepe meldet dann „Update verfügbar“). */
export const SHORTCUT_VERSION = 2;
/** Die fertigen Kurzbefehle (Dateien public/kurzbefehle/<Name>.shortcut, geladen über /api/shortcut/file/<Name>). */
export const SHORTCUT_FILES = ['Kiepe', 'Auf die Einkaufsliste', 'Rezept an Kiepe', 'Bon an Kiepe', 'Was gibt es heute', 'Ich gehe einkaufen'] as const;
export const shortcutFileUrl = (name: string) => `/api/shortcut/file/${encodeURIComponent(name)}`;

// ---------- Karten-Menüs (vCards) ----------
// Die Kurzbefehle zeigen Auswahllisten als „Kontakte“: jede Wahl ist eine Karte mit Symbol, Titel und Unterzeile.
// Kiepe liefert die Karten als vCard-Text; der Kurzbefehl nennt ihn „Kiepe.vcf“ und lässt daraus wählen. Die
// gewählte Karte liest er über ihren Namen zurück (bei Menüs über `keys`: Name → fester Schlüssel).

export interface Card {
  /** fester Schlüssel für Menüs (der Kurzbefehl verzweigt danach); Namen dürfen sich ändern und übersetzt sein */
  key?: string;
  name: string;
  sub?: string;
  icon?: ShortcutIcon;
}

/** Text für vCard-Felder: Zeilenumbrüche raus, \ , ; maskiert (RFC 2426). */
const vtext = (s: string) => s.replace(/\s*[\r\n]+\s*/g, ' ').trim().replace(/\\/g, '\\\\').replace(/,/g, '\\,').replace(/;/g, '\\;');

/** Karten als vCard-Text (eine Karte je Wahl, Reihenfolge bleibt). */
export function vcards(cards: Card[]): string {
  return cards.map((c) => [
    'BEGIN:VCARD', 'VERSION:3.0',
    `N;CHARSET=utf-8:${vtext(c.name)};;;;`,
    `FN;CHARSET=utf-8:${vtext(c.name)}`,
    ...(c.sub ? [`ORG;CHARSET=utf-8:${vtext(c.sub)};`] : []),
    ...(c.icon ? [`PHOTO;ENCODING=b;TYPE=PNG:${SHORTCUT_ICONS[c.icon]}`] : []),
    'END:VCARD',
  ].join('\n')).join('\n');
}

/** Karten-Menü für den Kurzbefehl: Überschrift, Karten, Name → Schlüssel. Namen müssen eindeutig sein. */
export function cardMenu(title: string, cards: Card[]) {
  const names = uniqueLabels(cards.map((c) => c.name.replace(/\s+/g, ' ').trim()));
  const named = cards.map((c, i) => ({ ...c, name: names[i] }));
  return { title, cards: vcards(named), names, keys: Object.fromEntries(named.filter((c) => c.key).map((c) => [c.name, c.key!])) };
}
