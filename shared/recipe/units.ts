/**
 * Einheiten für Rezepte: Erkennung (deutsch/englisch, Abkürzungen), Anzeige mit Plural und Umrechnung
 * zwischen metrisch und US-Maßen. Löffel bleiben Löffel (die hat jede Küche), Tassen und Unzen werden umgerechnet.
 */
export type Dimension = 'mass' | 'volume' | 'count';
export type UnitSystem = 'original' | 'metric' | 'us';

export interface UnitDef {
  id: string;
  dim: Dimension;
  /** Faktor zur Basiseinheit (g bzw. ml); bei Stückeinheiten 1 */
  base: number;
  de: [string, string];
  en: [string, string];
  /** Schreibweisen (bereits klein, ohne Punkt) */
  alias: string[];
  /** Anzeige mit Brüchen (½, ¼) statt Dezimalzahlen */
  fraction?: boolean;
  /** gehört zum US-System (wird bei „metrisch“ umgerechnet) */
  us?: boolean;
  /** metrische Einheit (wird bei „US“ umgerechnet) */
  metric?: boolean;
}

export const UNITS: UnitDef[] = [
  { id: 'mg', dim: 'mass', base: 0.001, de: ['mg', 'mg'], en: ['mg', 'mg'], alias: ['mg', 'milligramm', 'milligram', 'milligrams'], metric: true },
  { id: 'g', dim: 'mass', base: 1, de: ['g', 'g'], en: ['g', 'g'], alias: ['g', 'gr', 'gramm', 'gram', 'grams', 'gramme'], metric: true },
  { id: 'kg', dim: 'mass', base: 1000, de: ['kg', 'kg'], en: ['kg', 'kg'], alias: ['kg', 'kilo', 'kilogramm', 'kilogram', 'kilograms', 'kilos'], metric: true },
  { id: 'oz', dim: 'mass', base: 28.3495, de: ['oz', 'oz'], en: ['oz', 'oz'], alias: ['oz', 'ounce', 'ounces', 'unze', 'unzen'], us: true, fraction: true },
  { id: 'lb', dim: 'mass', base: 453.592, de: ['lb', 'lb'], en: ['lb', 'lb'], alias: ['lb', 'lbs', 'pound', 'pounds', 'pfund'], us: true, fraction: true },
  { id: 'ml', dim: 'volume', base: 1, de: ['ml', 'ml'], en: ['ml', 'ml'], alias: ['ml', 'milliliter', 'millilitre', 'milliliters', 'millilitres'], metric: true },
  { id: 'cl', dim: 'volume', base: 10, de: ['cl', 'cl'], en: ['cl', 'cl'], alias: ['cl', 'zentiliter', 'centiliter', 'centilitre'], metric: true },
  { id: 'dl', dim: 'volume', base: 100, de: ['dl', 'dl'], en: ['dl', 'dl'], alias: ['dl', 'deziliter', 'deciliter', 'decilitre'], metric: true },
  { id: 'l', dim: 'volume', base: 1000, de: ['l', 'l'], en: ['l', 'l'], alias: ['l', 'liter', 'litre', 'liters', 'litres', 'ltr'], metric: true },
  { id: 'tsp', dim: 'volume', base: 5, de: ['TL', 'TL'], en: ['tsp', 'tsp'], alias: ['tl', 'teeloeffel', 'teelöffel', 'tsp', 'teaspoon', 'teaspoons', 't'], fraction: true },
  { id: 'tbsp', dim: 'volume', base: 15, de: ['EL', 'EL'], en: ['tbsp', 'tbsp'], alias: ['el', 'essloeffel', 'esslöffel', 'tbsp', 'tbs', 'tablespoon', 'tablespoons', 'tbl'], fraction: true },
  { id: 'floz', dim: 'volume', base: 30, de: ['fl oz', 'fl oz'], en: ['fl oz', 'fl oz'], alias: ['floz', 'fl oz', 'fluid ounce', 'fluid ounces'], us: true, fraction: true },
  { id: 'cup', dim: 'volume', base: 240, de: ['Cup', 'Cups'], en: ['cup', 'cups'], alias: ['cup', 'cups', 'c'], us: true, fraction: true },
  { id: 'tasse', dim: 'volume', base: 200, de: ['Tasse', 'Tassen'], en: ['cup', 'cups'], alias: ['tasse', 'tassen'], fraction: true },
  { id: 'pint', dim: 'volume', base: 473.176, de: ['Pint', 'Pints'], en: ['pint', 'pints'], alias: ['pint', 'pints', 'pt'], us: true, fraction: true },
  { id: 'quart', dim: 'volume', base: 946.353, de: ['Quart', 'Quarts'], en: ['quart', 'quarts'], alias: ['quart', 'quarts', 'qt'], us: true, fraction: true },
  { id: 'msp', dim: 'count', base: 1, de: ['Msp.', 'Msp.'], en: ['pinch', 'pinches'], alias: ['msp', 'messerspitze', 'messerspitzen'], fraction: true },
  { id: 'prise', dim: 'count', base: 1, de: ['Prise', 'Prisen'], en: ['pinch', 'pinches'], alias: ['prise', 'prisen', 'pinch', 'pinches', 'pr'], fraction: true },
  { id: 'dash', dim: 'count', base: 1, de: ['Spritzer', 'Spritzer'], en: ['dash', 'dashes'], alias: ['spritzer', 'dash', 'dashes', 'splash'], fraction: true },
  { id: 'drop', dim: 'count', base: 1, de: ['Tropfen', 'Tropfen'], en: ['drop', 'drops'], alias: ['tropfen', 'drop', 'drops'] },
  { id: 'pck', dim: 'count', base: 1, de: ['Pck.', 'Pck.'], en: ['pack', 'packs'], alias: ['pck', 'pkg', 'pk', 'packung', 'packungen', 'paeckchen', 'päckchen', 'pack', 'packs', 'packet', 'packets', 'package', 'packages', 'tuetchen', 'tütchen', 'pkt'], fraction: true },
  { id: 'can', dim: 'count', base: 1, de: ['Dose', 'Dosen'], en: ['can', 'cans'], alias: ['dose', 'dosen', 'can', 'cans', 'tin', 'tins', 'ds'], fraction: true },
  { id: 'jar', dim: 'count', base: 1, de: ['Glas', 'Gläser'], en: ['jar', 'jars'], alias: ['glas', 'glaeser', 'gläser', 'jar', 'jars'], fraction: true },
  { id: 'becher', dim: 'count', base: 1, de: ['Becher', 'Becher'], en: ['tub', 'tubs'], alias: ['becher', 'tub', 'tubs', 'carton'], fraction: true },
  { id: 'bunch', dim: 'count', base: 1, de: ['Bund', 'Bund'], en: ['bunch', 'bunches'], alias: ['bund', 'bd', 'bunch', 'bunches'], fraction: true },
  { id: 'clove', dim: 'count', base: 1, de: ['Zehe', 'Zehen'], en: ['clove', 'cloves'], alias: ['zehe', 'zehen', 'clove', 'cloves'], fraction: true },
  { id: 'slice', dim: 'count', base: 1, de: ['Scheibe', 'Scheiben'], en: ['slice', 'slices'], alias: ['scheibe', 'scheiben', 'slice', 'slices', 'sch'], fraction: true },
  { id: 'handful', dim: 'count', base: 1, de: ['Handvoll', 'Handvoll'], en: ['handful', 'handfuls'], alias: ['handvoll', 'hand voll', 'handful', 'handfuls'], fraction: true },
  { id: 'sprig', dim: 'count', base: 1, de: ['Zweig', 'Zweige'], en: ['sprig', 'sprigs'], alias: ['zweig', 'zweige', 'zweiglein', 'sprig', 'sprigs'], fraction: true },
  { id: 'stalk', dim: 'count', base: 1, de: ['Stange', 'Stangen'], en: ['stalk', 'stalks'], alias: ['stange', 'stangen', 'stalk', 'stalks', 'stick', 'sticks'], fraction: true },
  { id: 'stem', dim: 'count', base: 1, de: ['Stiel', 'Stiele'], en: ['stem', 'stems'], alias: ['stiel', 'stiele', 'stängel', 'staengel', 'stem', 'stems'], fraction: true },
  { id: 'leaf', dim: 'count', base: 1, de: ['Blatt', 'Blätter'], en: ['leaf', 'leaves'], alias: ['blatt', 'blaetter', 'blätter', 'leaf', 'leaves'], fraction: true },
  { id: 'head', dim: 'count', base: 1, de: ['Kopf', 'Köpfe'], en: ['head', 'heads'], alias: ['kopf', 'koepfe', 'köpfe', 'head', 'heads'], fraction: true },
  { id: 'bulb', dim: 'count', base: 1, de: ['Knolle', 'Knollen'], en: ['bulb', 'bulbs'], alias: ['knolle', 'knollen', 'bulb', 'bulbs'], fraction: true },
  { id: 'cube', dim: 'count', base: 1, de: ['Würfel', 'Würfel'], en: ['cube', 'cubes'], alias: ['wuerfel', 'würfel', 'cube', 'cubes'], fraction: true },
  { id: 'bag', dim: 'count', base: 1, de: ['Beutel', 'Beutel'], en: ['bag', 'bags'], alias: ['beutel', 'bag', 'bags', 'sachet', 'sachets'], fraction: true },
  { id: 'tuete', dim: 'count', base: 1, de: ['Tüte', 'Tüten'], en: ['bag', 'bags'], alias: ['tuete', 'tüte', 'tueten', 'tüten'], fraction: true },
  { id: 'schuss', dim: 'count', base: 1, de: ['Schuss', 'Schuss'], en: ['splash', 'splashes'], alias: ['schuss', 'schuß'], fraction: true },
  { id: 'bottle', dim: 'count', base: 1, de: ['Flasche', 'Flaschen'], en: ['bottle', 'bottles'], alias: ['flasche', 'flaschen', 'fl', 'bottle', 'bottles'], fraction: true },
  { id: 'roll', dim: 'count', base: 1, de: ['Rolle', 'Rollen'], en: ['roll', 'rolls'], alias: ['rolle', 'rollen', 'roll', 'rolls'], fraction: true },
  { id: 'bar', dim: 'count', base: 1, de: ['Tafel', 'Tafeln'], en: ['bar', 'bars'], alias: ['tafel', 'tafeln', 'bar', 'bars'], fraction: true },
  { id: 'cup2', dim: 'count', base: 1, de: ['Schale', 'Schalen'], en: ['punnet', 'punnets'], alias: ['schale', 'schalen', 'punnet', 'punnets'], fraction: true },
  { id: 'piece', dim: 'count', base: 1, de: ['Stück', 'Stück'], en: ['piece', 'pieces'], alias: ['stueck', 'stück', 'stk', 'st', 'piece', 'pieces', 'pc', 'pcs'], fraction: true },
  { id: 'portion', dim: 'count', base: 1, de: ['Portion', 'Portionen'], en: ['serving', 'servings'], alias: ['portion', 'portionen', 'serving', 'servings'], fraction: true },
];

const BY_ID = new Map(UNITS.map((u) => [u.id, u]));
const BY_ALIAS = new Map<string, UnitDef>();
for (const u of UNITS) for (const a of u.alias) BY_ALIAS.set(a, u);

/** Einheit zu einem Wort (mit oder ohne Punkt, Groß/klein egal). „T“ (US-Esslöffel) und „t“ (Teelöffel) werden unterschieden. */
export function findUnit(word: string): UnitDef | undefined {
  const w = word.trim();
  if (w === 'T' || w === 'Tbsp' || w === 'TBSP') return BY_ID.get('tbsp');
  const k = w.toLowerCase().replace(/\.$/, '').replace(/\s+/g, ' ');
  if (k === 'c' && w !== 'c') return undefined;
  return BY_ALIAS.get(k) ?? BY_ALIAS.get(k.replace(/\./g, ''));
}
export const unitById = (id: string | undefined): UnitDef | undefined => (id ? BY_ID.get(id) : undefined);

/** Alle Schreibweisen, längste zuerst (für reguläre Ausdrücke im Fließtext). */
export const UNIT_WORDS: string[] = [...BY_ALIAS.keys()].filter((a) => a.length > 1 || a === 'g' || a === 'l').sort((a, b) => b.length - a.length);

// ---------- Zahlen ----------
const VULGAR: Record<string, number> = { '½': 0.5, '¼': 0.25, '¾': 0.75, '⅓': 1 / 3, '⅔': 2 / 3, '⅛': 0.125, '⅜': 0.375, '⅝': 0.625, '⅞': 0.875, '⅕': 0.2, '⅖': 0.4, '⅗': 0.6, '⅘': 0.8, '⅙': 1 / 6, '⅚': 5 / 6 };
export const VULGAR_CHARS = Object.keys(VULGAR).join('');
const WORDS: Record<string, number> = {
  ein: 1, eine: 1, einen: 1, einem: 1, einer: 1, eins: 1, one: 1, a: 1, an: 1,
  zwei: 2, two: 2, drei: 3, three: 3, vier: 4, four: 4, fünf: 5, fuenf: 5, five: 5, sechs: 6, six: 6, sieben: 7, seven: 7,
  acht: 8, eight: 8, neun: 9, nine: 9, zehn: 10, ten: 10, elf: 11, eleven: 11, zwölf: 12, zwoelf: 12, twelve: 12, dutzend: 12, dozen: 12,
  halb: 0.5, halbe: 0.5, halben: 0.5, halbes: 0.5, halber: 0.5, half: 0.5, anderthalb: 1.5, eineinhalb: 1.5, viertel: 0.25, quarter: 0.25,
};
export const NUMBER_WORDS = WORDS;

/** „1“, „1,5“, „1.5“, „1/2“, „1 1/2“, „1½“, „½“, „zwei“ → Zahl */
export function parseAmount(s: string): number | undefined {
  const t = s.trim().replace(/⁄/g, '/');
  if (!t) return undefined;
  let m = /^(\d+)\s*([½¼¾⅓⅔⅛⅜⅝⅞⅕⅖⅗⅘⅙⅚])$/.exec(t);
  if (m) return parseInt(m[1], 10) + VULGAR[m[2]];
  if (VULGAR[t] !== undefined) return VULGAR[t];
  m = /^(\d+)\s+(\d+)\/(\d+)$/.exec(t);
  if (m) return parseInt(m[1], 10) + parseInt(m[2], 10) / (parseInt(m[3], 10) || 1);
  m = /^(\d+)\/(\d+)$/.exec(t);
  if (m) return parseInt(m[1], 10) / (parseInt(m[2], 10) || 1);
  if (/^\d+(?:[.,]\d+)?$/.test(t)) {
    // „1.000“ als Tausender lesen, „1.5“ als Dezimalzahl
    if (/^\d{1,3}\.\d{3}$/.test(t)) return parseInt(t.replace('.', ''), 10);
    return parseFloat(t.replace(',', '.'));
  }
  return WORDS[t.toLowerCase()];
}

const FRACTIONS: Array<[number, string]> = [[0.125, '⅛'], [0.25, '¼'], [1 / 3, '⅓'], [0.375, '⅜'], [0.5, '½'], [0.625, '⅝'], [2 / 3, '⅔'], [0.75, '¾'], [0.875, '⅞']];

/** Zahl hübsch: mit Brüchen (für Löffel, Tassen, Stück) oder Dezimal mit Komma (de) bzw. Punkt (en). */
export function formatNumber(n: number, opts: { fraction?: boolean; lang?: 'de' | 'en' } = {}): string {
  const lang = opts.lang ?? 'de';
  if (!isFinite(n)) return '';
  if (opts.fraction && n < 20) {
    const whole = Math.floor(n + 1e-9);
    const rest = n - whole;
    if (rest < 0.04) return String(whole);
    if (rest > 0.96) return String(whole + 1);
    let best = FRACTIONS[0];
    for (const f of FRACTIONS) if (Math.abs(f[0] - rest) < Math.abs(best[0] - rest)) best = f;
    if (Math.abs(best[0] - rest) < 0.05) return whole ? `${whole}${best[1]}` : best[1];
  }
  const r = roundSensible(n);
  const s = Number.isInteger(r) ? String(r) : String(r);
  return lang === 'de' ? s.replace('.', ',') : s;
}

/** Rundet skalierte Mengen so, wie man sie in der Küche abmessen würde. */
export function roundSensible(n: number): number {
  const a = Math.abs(n);
  if (a === 0) return 0;
  if (a < 1) return Math.round(n * 100) / 100;
  // Viertel bleiben exakt (1,25 l), sonst eine Nachkommastelle
  if (a < 10) return Math.abs(n * 4 - Math.round(n * 4)) < 0.01 ? Math.round(n * 4) / 4 : Math.round(n * 10) / 10;
  if (a < 50) return Math.round(n);
  if (a < 250) return Math.round(n / 5) * 5;
  if (a < 1000) return Math.round(n / 10) * 10;
  return Math.round(n / 50) * 50;
}

export interface Measure { amount: number; amountMax?: number; unit?: string }

/** Wählt die passende Größenordnung: 1500 g → 1,5 kg, 0,25 l → 250 ml. */
export function normalizeMagnitude(m: Measure): Measure {
  const u = unitById(m.unit);
  if (!u) return m;
  const hi = m.amountMax ?? m.amount;
  const conv = (to: string): Measure => {
    const t = unitById(to)!;
    return { amount: (m.amount * u.base) / t.base, amountMax: m.amountMax === undefined ? undefined : (m.amountMax * u.base) / t.base, unit: to };
  };
  if (u.id === 'g' && m.amount >= 1000) return conv('kg');
  if (u.id === 'kg' && hi < 1) return conv('g');
  if (u.id === 'ml' && m.amount >= 1000) return conv('l');
  if ((u.id === 'l') && hi < 1) return conv('ml');
  if (u.id === 'mg' && m.amount >= 1000) return conv('g');
  if (u.id === 'oz' && m.amount >= 16) return conv('lb');
  return m;
}

/** Rechnet eine Menge in das gewünschte System um. Stückeinheiten, Löffel und Tassen (deutsch) bleiben. */
export function convertMeasure(m: Measure, system: UnitSystem): Measure {
  const u = unitById(m.unit);
  if (!u || system === 'original') return normalizeMagnitude(m);
  const map = (to: string): Measure => {
    const t = unitById(to)!;
    return { amount: (m.amount * u.base) / t.base, amountMax: m.amountMax === undefined ? undefined : (m.amountMax * u.base) / t.base, unit: to };
  };
  if (system === 'metric' && u.us) {
    if (u.dim === 'mass') return normalizeMagnitude(map('g'));
    return normalizeMagnitude(map('ml'));
  }
  if (system === 'us' && u.metric) {
    const baseAmt = m.amount * u.base;
    if (u.dim === 'mass') return baseAmt >= 453 ? map('lb') : map('oz');
    // Volumen: kleine Mengen in Löffeln, sonst Cups
    if (baseAmt < 14) return map('tsp');
    if (baseAmt < 59) return map('tbsp');
    return map('cup');
  }
  if (system === 'us' && u.id === 'tasse') return map('cup');
  return normalizeMagnitude(m);
}

export function unitLabel(unit: string | undefined, amount: number, lang: 'de' | 'en' = 'de'): string {
  const u = unitById(unit);
  if (!u) return unit ?? '';
  const [sg, pl] = lang === 'en' ? u.en : u.de;
  return amount > 1 + 1e-9 ? pl : sg;
}

/** „250 g“, „1½ EL“, „2–3 Zehen“ */
export function formatMeasure(m: Measure, lang: 'de' | 'en' = 'de'): string {
  const u = unitById(m.unit);
  const frac = !!u?.fraction || !u;
  const a = formatNumber(m.amount, { fraction: frac, lang });
  const b = m.amountMax !== undefined && Math.abs(m.amountMax - m.amount) > 1e-9 ? formatNumber(m.amountMax, { fraction: frac, lang }) : undefined;
  const num = b ? `${a}–${b}` : a;
  const label = u ? unitLabel(m.unit, m.amountMax ?? m.amount, lang) : m.unit ?? '';
  return label ? `${num} ${label}` : num;
}

// ---------- Temperaturen ----------
export const cToF = (c: number) => Math.round((c * 9) / 5 + 32);
export const fToC = (f: number) => Math.round((((f - 32) * 5) / 9) / 5) * 5;
