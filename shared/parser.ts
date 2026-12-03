import type { CatalogItem } from './types';
import type { Matcher } from './matcher';
import { normalize } from './normalize';

export interface ParsedEntry {
  /** Originaltext des Abschnitts */
  raw: string;
  /** Anzeigename (Katalogname oder bereinigter Freitext) */
  name: string;
  /** erkannter Katalogartikel */
  item?: CatalogItem;
  /** ähnlicher Katalogartikel, wenn der Name frei bleibt (liefert Icon und Kategorie) */
  hint?: CatalogItem;
  score?: number;
  amount?: number;
  unit?: string;
  /** "2 kg", "3", "2 Packungen" */
  quantity?: string;
  /** zusätzliche Angabe, z. B. "fettarm" */
  note?: string;
  /** Menge + Angabe als eine Zeile, wie sie am Artikel steht */
  spec: string;
}

const NUMBER_WORDS: Record<string, number> = {
  ein: 1, eine: 1, einen: 1, einer: 1, eins: 1, one: 1, a: 1, an: 1,
  zwei: 2, two: 2, drei: 3, three: 3, vier: 4, four: 4, fuenf: 5, five: 5,
  sechs: 6, six: 6, sieben: 7, seven: 7, acht: 8, eight: 8, neun: 9, nine: 9,
  zehn: 10, ten: 10, elf: 11, eleven: 11, zwoelf: 12, twelve: 12, dutzend: 12, dozen: 12,
  zwanzig: 20, dreissig: 30, fuenfzig: 50, hundert: 100,
  halb: 0.5, halbe: 0.5, halben: 0.5, halbes: 0.5, half: 0.5,
  anderthalb: 1.5, eineinhalb: 1.5,
};

/** Einheiten: normalisierte Schreibweisen -> [Singular, Plural] */
const UNITS: Array<[string[], string, string]> = [
  [['kg', 'kilo', 'kilogramm', 'kilos'], 'kg', 'kg'],
  [['g', 'gr', 'gramm', 'grams', 'gram'], 'g', 'g'],
  [['mg'], 'mg', 'mg'],
  [['l', 'liter', 'litre', 'litres', 'liters', 'ltr'], 'l', 'l'],
  [['ml', 'milliliter'], 'ml', 'ml'],
  [['cl'], 'cl', 'cl'],
  [['dl'], 'dl', 'dl'],
  [['lb', 'lbs', 'pound', 'pounds'], 'lb', 'lb'],
  [['oz', 'ounce', 'ounces'], 'oz', 'oz'],
  [['stk', 'stueck', 'st', 'pcs', 'pc', 'piece', 'pieces', 'x'], '', ''],
  [['pck', 'pkg', 'pack', 'packs', 'packung', 'packungen', 'paeckchen', 'packet', 'packets', 'package', 'packages', 'pk'], 'Packung', 'Packungen'],
  [['dose', 'dosen', 'can', 'cans', 'tin', 'tins'], 'Dose', 'Dosen'],
  [['flasche', 'flaschen', 'fl', 'bottle', 'bottles'], 'Flasche', 'Flaschen'],
  [['glas', 'glaeser', 'jar', 'jars'], 'Glas', 'Gläser'],
  [['becher'], 'Becher', 'Becher'],
  [['bund', 'buendel', 'bunch', 'bunches'], 'Bund', 'Bund'],
  [['beutel', 'bag', 'bags'], 'Beutel', 'Beutel'],
  [['tuete', 'tueten', 'tuetchen'], 'Tüte', 'Tüten'],
  [['kiste', 'kisten', 'kasten', 'kaesten', 'crate', 'crates', 'case'], 'Kiste', 'Kisten'],
  [['karton', 'kartons', 'box', 'boxes', 'schachtel', 'schachteln'], 'Packung', 'Packungen'],
  [['rolle', 'rollen', 'roll', 'rolls'], 'Rolle', 'Rollen'],
  [['netz', 'netze'], 'Netz', 'Netze'],
  [['tafel', 'tafeln', 'bar', 'bars'], 'Tafel', 'Tafeln'],
  [['scheibe', 'scheiben', 'slice', 'slices'], 'Scheibe', 'Scheiben'],
  [['schale', 'schalen', 'tray', 'punnet'], 'Schale', 'Schalen'],
  [['sack', 'saecke', 'sacks'], 'Sack', 'Säcke'],
  [['tube', 'tuben', 'tubes'], 'Tube', 'Tuben'],
  [['paar', 'pair', 'pairs'], 'Paar', 'Paar'],
  [['el', 'essloeffel', 'tbsp'], 'EL', 'EL'],
  [['tl', 'teeloeffel', 'tsp'], 'TL', 'TL'],
  [['tasse', 'tassen', 'cup', 'cups'], 'Tasse', 'Tassen'],
  [['prise', 'prisen', 'pinch'], 'Prise', 'Prisen'],
  [['zehe', 'zehen', 'clove', 'cloves'], 'Zehe', 'Zehen'],
  [['knolle', 'knollen'], 'Knolle', 'Knollen'],
  [['kopf', 'koepfe', 'head', 'heads'], 'Kopf', 'Köpfe'],
  [['laib', 'laibe', 'loaf', 'loaves'], 'Laib', 'Laibe'],
  [['portion', 'portionen', 'serving', 'servings'], 'Portion', 'Portionen'],
  [['eimer'], 'Eimer', 'Eimer'],
  [['kanister'], 'Kanister', 'Kanister'],
  [['blatt', 'blaetter'], 'Blatt', 'Blätter'],
  [['zweig', 'zweige', 'sprig', 'sprigs'], 'Zweig', 'Zweige'],
  [['stange', 'stangen', 'stick', 'sticks'], 'Stange', 'Stangen'],
  [['sixpack', 'six'], 'Sixpack', 'Sixpacks'],
];
const UNIT_MAP = new Map<string, { sg: string; pl: string }>();
for (const [keys, sg, pl] of UNITS) for (const k of keys) UNIT_MAP.set(k, { sg, pl });

// Komma trennt Artikel, außer als Dezimalkomma zwischen zwei Ziffern („1,5 kg“)
const SPLIT_RE = /\s*(?:\r?\n|[;•·]|(?<!\d),|,(?!\d)|\s+und\s+|\s+sowie\s+|\s+and\s+|\s+&\s+|\s+\+\s+|\s+plus\s+)\s*/i;
const LIST_BULLET_RE = /^\s*(?:[-*–—]|\d+[.)]|\[\s?[xX ]?\s?\])\s+/;

function parseNumber(tok: string): number | undefined {
  const t = tok.replace(',', '.');
  if (/^\d+(\.\d+)?$/.test(t)) return parseFloat(t);
  const fr = /^(\d+)\/(\d+)$/.exec(t);
  if (fr) return parseInt(fr[1], 10) / parseInt(fr[2], 10);
  const map: Record<string, number> = { '½': 0.5, '¼': 0.25, '¾': 0.75, '⅓': 1 / 3, '⅔': 2 / 3 };
  if (map[t] !== undefined) return map[t];
  return NUMBER_WORDS[normalize(tok)];
}

export function formatAmount(n: number): string {
  if (Number.isInteger(n)) return String(n);
  const nice: Record<string, string> = { '0.5': '½', '0.25': '¼', '0.75': '¾' };
  return nice[String(n)] ?? String(Math.round(n * 100) / 100).replace('.', ',');
}

export function formatQuantity(amount: number | undefined, unit: string | undefined): string | undefined {
  if (amount === undefined && !unit) return undefined;
  if (amount === undefined) return unit;
  // 1000 ml -> 1 l, 1500 g -> 1,5 kg
  if (unit === 'ml' && amount >= 1000) { amount = amount / 1000; unit = 'l'; }
  else if (unit === 'g' && amount >= 1000) { amount = amount / 1000; unit = 'kg'; }
  const u = unit ? UNIT_MAP.get(normalize(unit)) : undefined;
  const label = u ? (amount > 1 ? u.pl : u.sg) : unit ?? '';
  return label ? `${formatAmount(amount)} ${label}` : formatAmount(amount);
}

/** Zerlegt Freitext in einzelne Einträge. */
export function splitInput(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((l) => l.replace(LIST_BULLET_RE, ''))
    .join('\n')
    .split(SPLIT_RE)
    .map((s) => s.trim())
    .filter(Boolean);
}

interface Qty { amount?: number; unit?: string; rest: string[] }

function takeQuantity(tokens: string[]): Qty {
  const toks = [...tokens];
  let amount: number | undefined;
  let unit: string | undefined;

  const readUnit = (i: number): boolean => {
    const t = toks[i];
    if (!t) return false;
    const n = normalize(t);
    if (UNIT_MAP.has(n)) { unit = UNIT_MAP.get(n)!.sg || undefined; toks.splice(i, 1); return true; }
    return false;
  };

  // "ein paar" -> Menge offen lassen
  if (toks.length > 2 && normalize(toks[0]) === 'ein' && normalize(toks[1]) === 'paar') {
    toks.splice(0, 2);
    return { amount: undefined, unit: 'ein paar', rest: toks };
  }

  // führende Menge: "2", "2kg", "3x", "x3", "zwei", "1,5 l", "½"
  const first = toks[0] ?? '';
  const glued = /^(\d+(?:[.,]\d+)?|\d+\/\d+|[½¼¾⅓⅔])\s*([a-zA-ZäöüÄÖÜß.]+)$/.exec(first);
  const xPrefix = /^[x×](\d+)$/i.exec(first);
  if (glued && UNIT_MAP.has(normalize(glued[2]))) {
    amount = parseNumber(glued[1]);
    unit = UNIT_MAP.get(normalize(glued[2]))!.sg || undefined;
    toks.shift();
  } else if (xPrefix) {
    amount = parseInt(xPrefix[1], 10);
    toks.shift();
  } else if (toks.length > 1 && parseNumber(first) !== undefined) {
    amount = parseNumber(first);
    toks.shift();
    if (toks[0] && /^[x×]$/i.test(toks[0])) toks.shift();
    else readUnit(0);
  }
  // nachgestellte Menge: "Milch 2l", "Eier x10", "Äpfel (2 kg)", "Bier 2 Kisten"
  if (amount === undefined && toks.length > 1) {
    const last = toks[toks.length - 1].replace(/[()]/g, '');
    const g = /^(\d+(?:[.,]\d+)?)\s*([a-zA-ZäöüÄÖÜß.]+)$/.exec(last);
    const x = /^[x×]?(\d+)[x×]?$/i.exec(last);
    if (g && UNIT_MAP.has(normalize(g[2]))) {
      amount = parseNumber(g[1]);
      unit = UNIT_MAP.get(normalize(g[2]))!.sg || undefined;
      toks.pop();
    } else if (toks.length > 2 && UNIT_MAP.has(normalize(last)) && parseNumber(toks[toks.length - 2].replace(/[()]/g, '')) !== undefined) {
      unit = UNIT_MAP.get(normalize(last))!.sg || undefined;
      toks.pop();
      amount = parseNumber(toks.pop()!.replace(/[()]/g, ''));
    } else if (x && /[x×]/i.test(last)) {
      amount = parseInt(x[1], 10);
      toks.pop();
    } else if (/^\d+$/.test(last)) {
      amount = parseInt(last, 10);
      toks.pop();
    }
  }
  return { amount, unit, rest: toks };
}

/** Zerlegt einen Abschnitt in Menge, Artikel und Angabe. */
export function parseEntry(raw: string, matcher?: Matcher): ParsedEntry {
  const tokens = raw.replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  const q = takeQuantity(tokens);
  let rest = q.rest;
  let name = rest.join(' ');
  let note: string | undefined;
  let item: CatalogItem | undefined;
  let hint: CatalogItem | undefined;
  let score: number | undefined;

  if (matcher && rest.length) {
    // längste zusammenhängende Wortfolge finden, die sicher einem Artikel entspricht
    let best: { start: number; end: number; item: CatalogItem; score: number } | undefined;
    for (let len = rest.length; len >= 1 && !best; len--) {
      for (let start = 0; start + len <= rest.length; start++) {
        const phrase = rest.slice(start, start + len).join(' ');
        const r = matcher.best(phrase, 0.86);
        const leftover = [...rest.slice(0, start), ...rest.slice(start + len)];
        if (r && leftover.some(looksLikeNoun)) continue;
        if (r && (!best || r.score > best.score + 0.02 || (start === 0 && best.start !== 0 && r.score >= best.score - 0.02))) {
          best = { start, end: start + len, item: r.item, score: r.score };
        }
      }
    }
    if (best) {
      item = best.item;
      score = best.score;
      name = best.item.de;
      const extra = [...rest.slice(0, best.start), ...rest.slice(best.end)].join(' ').trim();
      note = extra || undefined;
    } else {
      // nichts sicher erkannt: unscharfe Suche über den ganzen Text
      const r = matcher.best(name, 0.5);
      if (r && r.reason === 'fuzzy' && r.score >= 0.72) { item = r.item; score = r.score; name = r.item.de; }
      else {
        if (r && r.reason !== 'word') hint = r.item;
        name = capitalize(name);
      }
    }
  } else {
    name = capitalize(name);
  }
  if (!name) name = raw.trim();
  const quantity = q.unit === 'ein paar' ? 'ein paar' : formatQuantity(q.amount, q.unit);
  const spec = [quantity, note].filter(Boolean).join(' · ');
  return { raw, name, item, hint, score, amount: q.amount, unit: q.unit === 'ein paar' ? undefined : q.unit, quantity, note, spec };
}

/** Zerlegt Freitext (Eingabefeld, eingefügte Liste, Spracheingabe) in Einträge. */
export function parseInput(text: string, matcher?: Matcher): ParsedEntry[] {
  return splitInput(text).map((part) => parseEntry(part, matcher));
}

function niceRound(v: number): number {
  return v >= 10 ? Math.round(v) : Math.round(v * 4) / 4 || Math.round(v * 100) / 100;
}

/** Skaliert die Menge eines erkannten Eintrags (Rezepte), inkl. Plural der Einheit. */
export function scaleEntry(p: ParsedEntry, factor: number): string | undefined {
  if (p.amount === undefined) return p.quantity;
  return formatQuantity(niceRound(p.amount * factor), p.unit);
}

/** Skaliert eine Mengenangabe (für Rezepte), z. B. "200 g" * 1.5 -> "300 g". */
export function scaleQuantity(spec: string, factor: number): string {
  if (factor === 1) return spec;
  return spec.replace(/(\d+(?:[.,]\d+)?|[½¼¾])/, (m) => {
    const n = parseNumber(m);
    if (n === undefined) return m;
    const v = n * factor;
    return formatAmount(niceRound(v));
  });
}

const ADJ_END = /(arm|frei|reich|e|er|es|en|em|ig|isch|lich|los|%|\d)$/i;
/** Großgeschriebenes Wort, das kein Zusatz ist: dann gehört es wohl zum Artikelnamen. */
function looksLikeNoun(tok: string): boolean {
  if (!/^[A-ZÄÖÜ]/.test(tok)) return false;
  const n = normalize(tok);
  if (n.length <= 3) return false;
  if (['bio', 'vegan', 'vegane', 'light', 'zero', 'gross', 'klein', 'frisch', 'frische', 'regional', 'demeter', 'fairtrade'].includes(n)) return false;
  return !ADJ_END.test(tok) || /[-]/.test(tok);
}

function capitalize(s: string): string {
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
}
