/**
 * Osta-PDF → Rezept, ohne KI und ohne DOM.
 *
 * Osta exportiert einzelne Rezepte als PDF: Seite 1 hat oben ein Titelfoto, rechts daneben Titel, „Serves: … Prep: … Cook: …“
 * und einen Nährwertkasten, darunter zweispaltig links die Zutaten (Aufzählungspunkte, Einträge umbrechen) und rechts nummerierte
 * Schritte; beides läuft auf Seite 2+ weiter. Die Eingabe sind Textstücke mit Position (aus pdf.js) und die Aufzählungspunkte als
 * Position – gelesen wird im Browser (web/src/recipes/ostapdf.ts).
 */
import { cleanText, emptyImport, sanitizeRecipe, type ImportedRecipe, type Nutrition } from './model';

/** Ein Textstück: x/y = linke untere Ecke der Grundlinie (PDF-Koordinaten, y wächst nach oben), size = Schriftgröße. */
export interface OstaItem { x: number; y: number; size: number; text: string }
export interface OstaPage { width: number; items: OstaItem[]; /** Mittelpunkte kleiner ausgefüllter Flächen (Aufzählungspunkte) */ bullets: Array<{ x: number; y: number }> }

const ING_HEAD = /^(ingredients?|zutaten|ingr[ée]dients?|ingredientes|ingredienti)\s*:?$/iu;
const STEP_HEAD = /^(steps?|directions?|instructions?|method|preparation|zubereitung|anleitung|schritte|zubereitungsschritte)\s*:?$/iu;

type MetaKey = 'servings' | 'prep' | 'cook' | 'total' | keyof Nutrition;
// längere Bezeichnungen zuerst, damit „Prep time“ vor „Prep“ greift
const LABELS: Array<[RegExp, MetaKey]> = [
  [/^(serves|servings|serving|yield|portionen|portion|ergibt|personen)$/iu, 'servings'],
  [/^(prep time|prep|preparation time|vorbereitungszeit|vorbereitung|arbeitszeit)$/iu, 'prep'],
  [/^(cook time|cook|cooking time|kochzeit|kochen|garzeit|backzeit)$/iu, 'cook'],
  [/^(total time|total|gesamtzeit|gesamt)$/iu, 'total'],
  [/^(calories|kalorien|energie|energy)$/iu, 'calories'],
  [/^(saturated fat|saturated|davon gesättigt|gesättigte fettsäuren)$/iu, 'saturatedFat'],
  [/^(fat|fett)$/iu, 'fat'],
  [/^(carbs|carbohydrates|carbohydrate|kohlenhydrate|kohlehydrate)$/iu, 'carbs'],
  [/^(protein|proteins|proteine|eiweiß|eiweiss)$/iu, 'protein'],
  [/^(sugar|sugars|zucker|davon zucker)$/iu, 'sugar'],
  [/^(fiber|fibre|ballaststoffe)$/iu, 'fiber'],
  [/^(sodium|natrium)$/iu, 'sodium'],
  [/^(salt|salz)$/iu, 'salt'],
];
const LABEL_WORDS = 'serves|servings|serving|yield|portionen|portion|ergibt|personen|prep time|prep|preparation time|vorbereitungszeit|vorbereitung|arbeitszeit|cook time|cook|cooking time|kochzeit|kochen|garzeit|backzeit|total time|total|gesamtzeit|gesamt|calories|kalorien|energie|energy|saturated fat|saturated|fat|fett|carbs|carbohydrates|carbohydrate|kohlenhydrate|kohlehydrate|protein|proteins|proteine|eiweiß|eiweiss|sugars|sugar|zucker|fiber|fibre|ballaststoffe|sodium|natrium|salt|salz';
const LABEL_RE = new RegExp(`(?<![\\p{L}])(${LABEL_WORDS})\\s*:`, 'giu');
const TIME_SIGNAL = /(?<![\p{L}])(serves|servings|portionen|prep|vorbereitung|cook|kochen|kochzeit)\s*:/iu;

interface Row { page: number; y: number; items: OstaItem[]; text: string; minX: number }

/** Leerraum um Klammern und Satzzeichen glätten (PDF-Textstücke liefern „( text )“). */
function tidy(s: string): string {
  return s.replace(/\s+/g, ' ').replace(/([(\[{])\s+/g, '$1').replace(/\s+([)\]}.,;:!?])/g, '$1').trim();
}

/** Textstücke einer Region zu Zeilen (nach y von oben nach unten, innerhalb nach x). */
function toRows(items: OstaItem[], page: number): Row[] {
  const sorted = [...items].sort((a, b) => b.y - a.y || a.x - b.x);
  const rows: Row[] = [];
  for (const it of sorted) {
    const last = rows[rows.length - 1];
    const tol = Math.max(3, it.size * 0.35);
    if (last && Math.abs(last.y - it.y) <= tol) last.items.push(it);
    else rows.push({ page, y: it.y, items: [it], text: '', minX: 0 });
  }
  for (const r of rows) {
    r.items.sort((a, b) => a.x - b.x);
    r.text = tidy(r.items.map((i) => i.text).join(' '));
    r.minX = r.items[0].x;
    // Grundlinie des Textes (nicht der Nummer): das häufigste y der längsten Stücke
    r.y = r.items.reduce((best, i) => (i.text.length > best.text.length ? i : best), r.items[0]).y;
  }
  return rows.filter((r) => r.text);
}

const num = (s: string) => parseFloat(s.replace(',', '.'));
const fmt = (n: number, dec: number) => String(Math.round(n * 10 ** dec) / 10 ** dec).replace('.', ',');

/** „1 h 30 min“, „60 min“, „-“ → Minuten oder null */
export function parseOstaDuration(s: string): number | null {
  let total = 0;
  let found = false;
  for (const m of s.matchAll(/(\d+(?:[.,]\d+)?)\s*(d|days?|tage?|tg|h|hrs?|hours?|std\.?|stunden?|m|mins?|minutes?|minuten?)(?![\p{L}])/giu)) {
    const n = num(m[1]);
    const u = m[2].toLowerCase();
    total += /^(d|day|tag|tg)/.test(u) ? n * 1440 : /^(h|hr|hour|std|stund)/.test(u) ? n * 60 : n;
    found = true;
  }
  if (!found) { const bare = /^\s*(\d+)\s*$/.exec(s); if (bare) return Math.round(num(bare[1])) || null; }
  return found && total > 0 ? Math.round(total) : null;
}

/** Osta rechnet Eiweiß & Co. in „mg“ aus, meint aber Gramm; Nachkommastellen sind unsinnig lang. */
export function formatOstaNutrition(key: keyof Nutrition, raw: string): string {
  const m = /^\s*(\d+(?:[.,]\d+)?)\s*(kcal|kj|cal|mg|g|µg|mcg|ml)?\b/iu.exec(raw);
  if (!m) return cleanText(raw, 40);
  const n = num(m[1]);
  let unit = (m[2] ?? '').toLowerCase();
  if (key === 'calories') return unit === 'kj' ? `${fmt(n, 0)} kJ` : `${fmt(n, 0)} kcal`;
  if (key === 'servingSize') return cleanText(raw, 40);
  if (unit === 'mg' && ['protein', 'fat', 'saturatedFat', 'carbs', 'sugar', 'fiber'].includes(key) && n > 1) unit = 'g';
  if (!unit) unit = 'g';
  const u = unit === 'mcg' || unit === 'µg' ? 'µg' : unit;
  return `${fmt(n, 1)} ${u}`;
}

function parseMeta(text: string): Partial<Record<MetaKey, string>> {
  const out: Partial<Record<MetaKey, string>> = {};
  const hits = [...text.matchAll(LABEL_RE)];
  hits.forEach((h, i) => {
    const key = LABELS.find(([re]) => re.test(h[1]))?.[1];
    if (!key || out[key] !== undefined) return;
    out[key] = text.slice(h.index + h[0].length, hits[i + 1]?.index ?? text.length).trim();
  });
  return out;
}

function hash(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(36);
}

const startsEntry = (t: string) => /^(?:[\d¼½¾⅐-⅞]|[&+]|a |an |one |ein|eine |etwas |some |pinch|dash|handful|prise|handvoll)/iu.test(t);

/** Ist das ein Osta-PDF? (Zutaten-Überschrift links + „Serves:/Prep:/Cook:“ im Kopf) */
export function looksLikeOsta(pages: OstaPage[]): boolean {
  const p = pages[0];
  if (!p) return false;
  const head = p.items.find((i) => ING_HEAD.test(i.text.trim()) && i.x < p.width * 0.4);
  if (!head) return false;
  return TIME_SIGNAL.test(tidy(p.items.filter((i) => i.y > head.y).map((i) => i.text).join(' ')));
}

/** Liest ein Osta-PDF; null, wenn es keins ist. fallbackTitle (z. B. Dateiname) greift, wenn der Titel nicht lesbar ist. */
export function parseOsta(pages: OstaPage[], fallbackTitle = ''): ImportedRecipe | null {
  if (!looksLikeOsta(pages)) return null;
  const first = pages[0];
  const heading = first.items.find((i) => ING_HEAD.test(i.text.trim()) && i.x < first.width * 0.4)!;

  const header: OstaItem[] = [];
  const left: Row[] = [];
  const right: Row[] = [];
  const bullets: Array<{ page: number; x: number; y: number }> = [];
  pages.forEach((p, pi) => {
    const split = p.width * 0.44;
    const body = pi === 0 ? p.items.filter((i) => i !== heading && i.y <= heading.y + 20) : p.items;
    if (pi === 0) header.push(...p.items.filter((i) => i.y > heading.y + 20));
    left.push(...toRows(body.filter((i) => i.x < split), pi));
    right.push(...toRows(body.filter((i) => i.x >= split), pi));
    for (const b of p.bullets) bullets.push({ page: pi, ...b });
  });

  // ---- Kopf: Titel = größte Schrift, der Rest sind Angaben
  const r = emptyImport();
  const maxSize = Math.max(0, ...header.map((i) => i.size));
  const titleItems = header.filter((i) => i.size >= maxSize * 0.8);
  r.title = tidy(toRows(titleItems, 0).map((x) => x.text).join(' ')) || cleanText(fallbackTitle, 200);
  const meta = parseMeta(tidy(toRows(header.filter((i) => !titleItems.includes(i)), 0).map((x) => x.text).join(' ')));
  const servings = meta.servings ? /\d+/.exec(meta.servings) : null;
  r.servings = servings ? parseInt(servings[0], 10) : null;
  r.yieldText = '';
  r.prepMin = meta.prep ? parseOstaDuration(meta.prep) : null;
  r.cookMin = meta.cook ? parseOstaDuration(meta.cook) : null;
  r.totalMin = meta.total ? parseOstaDuration(meta.total) : null;
  for (const k of ['calories', 'protein', 'fat', 'saturatedFat', 'carbs', 'sugar', 'fiber', 'sodium', 'salt'] as const) {
    const v = meta[k];
    if (v) r.nutrition[k] = formatOstaNutrition(k, v);
  }

  // ---- Zutaten: Zeilen mit Aufzählungspunkt beginnen einen Eintrag, die übrigen sind Umbrüche
  const hasBullets = left.some((row) => bullets.some((b) => b.page === row.page && row.minX - b.x > 0 && row.minX - b.x < 30 && b.y - row.y > -4 && b.y - row.y < 14));
  const ingredients: string[] = [];
  for (const row of left) {
    if (ING_HEAD.test(row.text)) continue;
    const bulleted = bullets.some((b) => b.page === row.page && row.minX - b.x > 0 && row.minX - b.x < 30 && b.y - row.y > -4 && b.y - row.y < 14);
    const wrapped = ingredients.length > 0 && (hasBullets ? !bulleted : !startsEntry(row.text) && /^[\p{Ll}(]/u.test(row.text));
    if (wrapped) ingredients[ingredients.length - 1] = tidy(`${ingredients[ingredients.length - 1]} ${row.text}`);
    else ingredients.push(row.text);
  }
  r.ingredients = ingredients;

  // ---- Schritte: nummeriert („1 …“); die Nummer steht links vom Text
  const rrows = right.filter((row) => !STEP_HEAD.test(row.text));
  const markerX = Math.min(Infinity, ...rrows.map((row) => row.minX));
  const steps: string[] = [];
  let loose = false;
  for (const row of rrows) {
    const lead = row.items[0];
    const marker = /^(\d{1,3})[.):]?$/.exec(lead.text.trim());
    if (marker && lead.x <= markerX + 8 && parseInt(marker[1], 10) === steps.length + 1) {
      steps.push(tidy(row.items.slice(1).map((i) => i.text).join(' ')));
    } else if (steps.length) {
      steps[steps.length - 1] = tidy(`${steps[steps.length - 1]} ${row.text}`);
    } else { steps.push(row.text); loose = true; }
  }
  // ohne Nummern: nach jedem Satzende ein neuer Schritt
  if (loose) {
    const all = rrows.map((row) => row.text);
    steps.length = 0;
    let cur = '';
    for (const t of all) { cur = tidy(`${cur} ${t}`); if (/[.!?]$/.test(cur)) { steps.push(cur); cur = ''; } }
    if (cur) steps.push(cur);
  }
  r.steps = steps.filter(Boolean);

  r.sourceName = 'Osta';
  r.sourceUid = `osta:${hash(`${r.title}\n${r.ingredients.join('\n')}`)}`;
  if (!r.ingredients.length && !r.steps.length) r.warnings.push('empty');
  return { ...r, ...sanitizeRecipe(r), images: [], folders: [], tagColors: {}, sourceUid: r.sourceUid, warnings: r.warnings };
}
