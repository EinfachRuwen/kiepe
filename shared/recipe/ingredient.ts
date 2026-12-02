/**
 * Zutatenzeilen verstehen: „1 Dose (400 g) gehackte Tomaten“, „Olivenöl, 2 EL“, „2–3 Zehen Knoblauch, fein gehackt“,
 * „Zwiebel(n)“ (Plural-Markierung), „# Für den Teig“ (Abschnitt). Daraus wird Menge, Einheit, Name und Zusatz.
 */
import { convertMeasure, findUnit, formatMeasure, NUMBER_WORDS, parseAmount, VULGAR_CHARS, type Measure, type UnitSystem } from './units';

export interface Ingredient {
  raw: string;
  /** gesetzt, wenn die Zeile eine Zwischenüberschrift ist */
  section?: string;
  amount?: number;
  amountMax?: number;
  /** Einheiten-ID aus units.ts */
  unit?: string;
  name: string;
  note?: string;
  /** Plural-Endung aus „Zwiebel(n)“ */
  plural?: string;
  optional?: boolean;
}

const NUM = `(?:\\d+\\s+\\d+\\s*[/⁄]\\s*\\d+|\\d+\\s*[${VULGAR_CHARS}]|\\d+\\s*[/⁄]\\s*\\d+|\\d+(?:[.,]\\d+)?|[${VULGAR_CHARS}])`;
const RANGE_RE = new RegExp(`^(${NUM})(?:\\s*(?:-|–|—|bis|to|or|oder)\\s*(${NUM}))?`, 'i');
const APPROX_RE = /^(?:ca\.?|circa|etwa|ungefähr|ungefaehr|about|approx\.?|approximately|~|≈)\s*/i;
const BULLET_RE = /^\s*(?:[-*•·▢□☐◦‣–]|\[\s?[xX ]?\s?\])\s*/;
const PLURAL_RE = /\s?\((n|en|e|s|er|r|nen)\)/i;
const OPTIONAL_RE = /\b(optional|nach belieben|nach geschmack|n\.\s?b\.|evtl\.?|eventuell|to taste|if desired|falls gewünscht)\b/i;

export function isSectionLine(line: string): string | null {
  const t = line.trim();
  const h = /^#{1,6}\s*(.+?)\s*#*$/.exec(t);
  if (h) return h[1].replace(/:$/, '').trim();
  // „Für den Teig:“, „Sauce:“ – kurz, ohne Ziffern, endet mit Doppelpunkt
  if (/:$/.test(t) && t.length <= 60 && !/\d/.test(t)) return t.slice(0, -1).trim();
  return null;
}

/** Liest die Einheit am Anfang von `s` (ein- oder zweiteilig, z. B. „fl oz“, „Hand voll“). */
function takeUnit(s: string): { unit?: string; rest: string } {
  const m2 = /^([A-Za-zÄÖÜäöüß]+\.?\s+[A-Za-zÄÖÜäöüß]+\.?)(?=\s|$|[,(])/.exec(s);
  if (m2) {
    const u = findUnit(m2[1]);
    if (u && /\s/.test(u.alias.find((a) => a.includes(' ')) ?? '')) return { unit: u.id, rest: s.slice(m2[0].length).trim() };
  }
  const m = /^([A-Za-zÄÖÜäöüß]+\.?)(?=\s|$|[,(]|\d)/.exec(s);
  if (m) {
    const u = findUnit(m[1]);
    if (u) return { unit: u.id, rest: s.slice(m[0].length).trim() };
  }
  return { rest: s };
}

function takeLeadingQuantity(s: string): { m?: Measure; rest: string } {
  let t = s.replace(APPROX_RE, '');
  const r = RANGE_RE.exec(t);
  let amount: number | undefined;
  let amountMax: number | undefined;
  if (r) {
    amount = parseAmount(r[1].replace(/\s*([/⁄])\s*/g, '/'));
    amountMax = r[2] ? parseAmount(r[2].replace(/\s*([/⁄])\s*/g, '/')) : undefined;
    // „500g“ angeklebt oder „1.000 g“
    t = t.slice(r[0].length).trim();
  } else {
    // Zahlwort: „eine Prise Salz“, „zwei Eier“, „a pinch of salt“
    const w = /^([A-Za-zÄÖÜäöüß]+)\s+/.exec(t);
    const n = w ? NUMBER_WORDS[w[1].toLowerCase()] : undefined;
    if (w && n !== undefined) {
      const after = t.slice(w[0].length);
      const u = takeUnit(after);
      const strong = n >= 2 || /^(halbe?n?s?|halber|anderthalb|eineinhalb)$/i.test(w[1]);
      if (u.unit || strong || /^(ein|eine|one)$/i.test(w[1])) {
        amount = n;
        t = after.trim();
      }
    }
  }
  if (amount === undefined) return { rest: s };
  t = t.replace(/^[x×]\s+/i, '');
  const u = takeUnit(t);
  let rest = u.rest.replace(/^(?:of|von)\s+/i, '');
  return { m: { amount, amountMax, unit: u.unit }, rest };
}

/** „Olivenöl, 2 EL“ oder „Butter: 100 g“ – Menge am Ende. */
function takeTrailingQuantity(s: string): { m?: Measure; rest: string } {
  const m = /^(.*?)(?:\s*[,:]\s*|\s+)((?:ca\.?\s*)?(?:\d[\d.,/⁄ ]*|[½¼¾⅓⅔])(?:\s*(?:-|–|bis)\s*\d[\d.,]*)?\s*[A-Za-zÄÖÜäöüß. ]{0,14})$/.exec(s);
  if (!m || !m[1].trim()) return { rest: s };
  const q = takeLeadingQuantity(m[2].trim());
  if (!q.m || q.rest) return { rest: s };
  // „Eier 3“ ohne Einheit nur mit Komma akzeptieren, sonst wäre „Pizza Margherita 2“ ein Fehlgriff
  if (!q.m.unit && !/[,:]\s*[^,:]*$/.test(s)) return { rest: s };
  return { m: q.m, rest: m[1].trim() };
}

export function parseIngredient(line: string): Ingredient {
  const raw = line.trim();
  const sec = isSectionLine(raw);
  if (sec) return { raw, section: sec, name: sec };
  let s = raw.replace(BULLET_RE, '').replace(/\s+/g, ' ').trim();
  let q = takeLeadingQuantity(s);
  if (!q.m) q = takeTrailingQuantity(s);
  s = q.rest;
  // Klammer direkt nach der Einheit („1 Dose (400 g) Tomaten“) wird zum Zusatz
  const notes: string[] = [];
  const lead = /^\(([^)]*)\)\s*/.exec(s);
  if (lead) { notes.push(lead[1].trim()); s = s.slice(lead[0].length); }
  let plural: string | undefined;
  const pm = PLURAL_RE.exec(s);
  if (pm) { plural = pm[1].toLowerCase(); s = (s.slice(0, pm.index) + s.slice(pm.index + pm[0].length)).replace(/\s+,/g, ',').trim(); }
  // Name und Zusatz: erstes Komma trennt („Oregano , getrocknet“)
  let name = s;
  const comma = /\s*,\s*/.exec(s);
  if (comma && comma.index > 0) { name = s.slice(0, comma.index); notes.push(s.slice(comma.index + comma[0].length)); }
  // übrige Klammern im Namen sind Zusatzangaben
  name = name.replace(/\s*\(([^)]*)\)\s*/g, (_m, inner: string) => { if (inner.trim()) notes.push(inner.trim()); return ' '; }).replace(/\s+/g, ' ').trim();
  if (!name && notes.length) name = notes.shift()!;
  const note = notes.filter(Boolean).join(', ').trim() || undefined;
  const optional = OPTIONAL_RE.test(raw) || undefined;
  const ing: Ingredient = { raw, name: name || raw, note, plural, optional };
  if (q.m) { ing.amount = q.m.amount; ing.amountMax = q.m.amountMax; ing.unit = q.m.unit; }
  return ing;
}

export interface FormattedIngredient { quantity: string; name: string; note: string; measure?: Measure }

/** Menge (skaliert und umgerechnet), Name (mit Plural) und Zusatz zur Anzeige. */
export function formatIngredient(ing: Ingredient, opts: { factor?: number; system?: UnitSystem; lang?: 'de' | 'en' } = {}): FormattedIngredient {
  const factor = opts.factor ?? 1;
  const lang = opts.lang ?? 'de';
  if (ing.section) return { quantity: '', name: ing.section, note: '' };
  let quantity = '';
  let shown: number | undefined;
  let measure: Measure | undefined;
  if (ing.amount !== undefined) {
    measure = convertMeasure({ amount: ing.amount * factor, amountMax: ing.amountMax === undefined ? undefined : ing.amountMax * factor, unit: ing.unit }, opts.system ?? 'original');
    quantity = formatMeasure(measure, lang);
    shown = measure.amountMax ?? measure.amount;
  }
  let name = ing.name;
  // „Zwiebel(n)“: Einzahl nur bei höchstens einem Stück, sonst Mehrzahl („500 g Kartoffeln“, „2 Zwiebeln“)
  // Mit Einheit gehört die Markierung meist zur Einheit („1 Prise Salz (n)“), dann bleibt der Name, wie er ist.
  if (ing.plural && (!ing.unit || ing.unit === 'piece') && (shown === undefined || shown > 1.01) && !name.endsWith(ing.plural)) name += ing.plural;
  // ohne Markierung: Einzahl/Mehrzahl folgt der skalierten Stückzahl („1 Zwiebel“ ×2 → „2 Zwiebeln“, „3 Eier“ ×⅓ → „1 Ei“)
  else if (!ing.plural && lang === 'de' && (!ing.unit || ing.unit === 'piece') && ing.amount !== undefined && shown !== undefined && factor !== 1) {
    const was = (ing.amountMax ?? ing.amount) > 1.01;
    const now = shown > 1.01;
    if (was !== now) name = germanNumber(name, now);
  }
  return { quantity, name, note: ing.note ?? '', measure };
}

const NO_PLURAL = /(würfel|wuerfel|löffel|loeffel|mittel|fenchel|spargel|kümmel|beutel|deckel|zucchini|paprika|mango|avocado|kiwi|chili|tortilla)$/i;
/** Deutsche Ein-/Mehrzahl für das letzte Wort häufiger Zutaten (Zwiebel/Zwiebeln, Tomate/Tomaten, Ei/Eier, Apfel/Äpfel). */
export function germanNumber(name: string, plural: boolean): string {
  const m = /^(.*?)([A-Za-zÄÖÜäöüß-]+)$/.exec(name);
  if (!m) return name;
  const [, head, word] = m;
  if (NO_PLURAL.test(word)) return name;
  let w = word;
  if (plural) {
    if (/(^|-)ei$/i.test(w)) w += 'er';
    else if (/apfel$/i.test(w)) w = w.replace(/apfel$/i, (x) => (x[0] === 'A' ? 'Äpfel' : 'äpfel'));
    else if (/(e|el)$/.test(w) && w.length > 3) w += 'n';
  } else {
    if (/(^|-)eier$/i.test(w)) w = w.slice(0, -2);
    else if (/äpfel$/i.test(w)) w = w.replace(/äpfel$/i, (x) => (x[0] === 'Ä' ? 'Apfel' : 'apfel'));
    else if (/(en|eln)$/.test(w) && w.length > 5 && !/(chen|lein)$/.test(w)) w = w.slice(0, -1);
  }
  return head + w;
}

/** Eine Zeile wieder als Text (für Liste, Teilen, Export). */
export function ingredientLine(ing: Ingredient, opts: { factor?: number; system?: UnitSystem; lang?: 'de' | 'en' } = {}): string {
  if (ing.section) return ing.section;
  const f = formatIngredient(ing, opts);
  return [f.quantity, f.name].filter(Boolean).join(' ') + (f.note ? `, ${f.note}` : '');
}

/** Kurzer Schlüssel für Vergleiche (Zutat im Schritt, Vorratsabgleich). */
export function ingredientKey(name: string): string {
  return name.toLowerCase().replace(/ß/g, 'ss').normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9Ѐ-ӿ ]+/g, ' ').replace(/\s+/g, ' ').trim();
}

/** Zutaten, die fast jede Küche hat: werden beim Übernehmen auf die Einkaufsliste nicht vorausgewählt. */
const STAPLES = ['salz', 'pfeffer', 'salz und pfeffer', 'salz pfeffer', 'wasser', 'leitungswasser', 'eiswasser', 'warmes wasser', 'salt', 'pepper', 'salt and pepper', 'water', 'oel', 'öl', 'zucker', 'sugar', 'eis', 'ice'];
export function isStaple(ing: Ingredient): boolean {
  const k = ingredientKey(ing.name);
  return STAPLES.includes(k) || /^(salz|pfeffer|wasser|water|salt)\b/.test(k) && k.split(' ').length <= 3 && !/(butter|stange|zitrone)/.test(k);
}
