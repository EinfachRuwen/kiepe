/** Datenmodell eines Rezepts (API, Import, Export). Zutaten und Schritte sind Zeilen, „# …“ ist eine Zwischenüberschrift. */
export interface Nutrition {
  calories?: string; protein?: string; fat?: string; saturatedFat?: string; carbs?: string; sugar?: string; fiber?: string; sodium?: string; salt?: string; servingSize?: string;
}
export const NUTRITION_KEYS: Array<keyof Nutrition> = ['calories', 'protein', 'fat', 'saturatedFat', 'carbs', 'sugar', 'fiber', 'salt', 'sodium', 'servingSize'];

export interface RecipeData {
  title: string;
  description: string;
  servings: number | null;
  yieldText: string;
  prepMin: number | null;
  cookMin: number | null;
  totalMin: number | null;
  ingredients: string[];
  steps: string[];
  notes: string;
  nutrition: Nutrition;
  tags: string[];
  sourceUrl: string | null;
  sourceName: string;
  author: string;
  /** externes Bild (wird beim Import nach Möglichkeit übernommen) */
  imageUrl: string | null;
  rating: number;
  favorite: boolean;
}

/** Ergebnis eines Imports: Rezept plus Bilder und Zusatzinfos aus der Quelle. */
export interface ImportedRecipe extends RecipeData {
  /** Bilder als data:-URL oder http(s)-Adresse; das erste wird Titelbild */
  images: string[];
  /** Ordnernamen aus der Quelle */
  folders: string[];
  /** Tag-Farben aus der Quelle */
  tagColors: Record<string, string>;
  /** stabile ID der Quelle (doppelte Importe erkennen) */
  sourceUid: string | null;
  /** Hinweise (z. B. „leer“), nur für die Vorschau */
  warnings: string[];
  /** Datum des Social-Beitrags (ISO 8601, UTC), falls die Plattformseite es liefert. Nur bei Importen aus Instagram, TikTok, YouTube und Seiten mit article:published_time. */
  postedAt?: string;
}

export function emptyRecipe(): RecipeData {
  return { title: '', description: '', servings: null, yieldText: '', prepMin: null, cookMin: null, totalMin: null, ingredients: [], steps: [], notes: '', nutrition: {}, tags: [], sourceUrl: null, sourceName: '', author: '', imageUrl: null, rating: 0, favorite: false };
}
export function emptyImport(): ImportedRecipe {
  return { ...emptyRecipe(), images: [], folders: [], tagColors: {}, sourceUid: null, warnings: [] };
}

// Benannte Entities: alle aus Latin-1 (Umlaute, Akzente, ß …) und die üblichen Satzzeichen
const LATIN1 = 'nbsp iexcl cent pound curren yen brvbar sect uml copy ordf laquo not shy reg macr deg plusmn sup2 sup3 acute micro para middot cedil sup1 ordm raquo frac14 frac12 frac34 iquest Agrave Aacute Acirc Atilde Auml Aring AElig Ccedil Egrave Eacute Ecirc Euml Igrave Iacute Icirc Iuml ETH Ntilde Ograve Oacute Ocirc Otilde Ouml times Oslash Ugrave Uacute Ucirc Uuml Yacute THORN szlig agrave aacute acirc atilde auml aring aelig ccedil egrave eacute ecirc euml igrave iacute icirc iuml eth ntilde ograve oacute ocirc otilde ouml divide oslash ugrave uacute ucirc uuml yacute thorn yuml'.split(' ');
const ENTITIES: Record<string, string> = {
  ...Object.fromEntries(LATIN1.map((n, i) => [n, String.fromCharCode(160 + i)])),
  nbsp: ' ', amp: '&', quot: '"', apos: "'", lt: '<', gt: '>',
  ndash: '–', mdash: '—', hellip: '…', bull: '•', euro: '€', trade: '™', minus: '−', thinsp: ' ', ensp: ' ', emsp: ' ', zwnj: '', zwj: '', shy: '',
  bdquo: '"', ldquo: '"', rdquo: '"', lsquo: "'", rsquo: "'", sbquo: "'", laquo: '«', raquo: '»', lsaquo: '‹', rsaquo: '›',
  frac13: '⅓', frac23: '⅔', frac15: '⅕', frac18: '⅛', frac38: '⅜', frac58: '⅝', frac78: '⅞', OElig: 'Œ', oelig: 'œ', Scaron: 'Š', scaron: 'š', Yuml: 'Ÿ',
};
/** HTML-Entities auflösen (eine Ebene; benannte, dezimale und hexadezimale). Unbekannte bleiben stehen. */
const decodeEntities = (s: string): string => s.replace(/&(#\d{1,7}|#x[0-9a-f]{1,6}|[a-z][a-z0-9]{1,8});/gi, (m, e: string) => {
  if (e[0] === '#') {
    const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : m;
  }
  return ENTITIES[e] ?? ENTITIES[e.toLowerCase()] ?? m;
});
export { decodeEntities };

/** Text bereinigen: HTML-Reste und Entities entfernen, Leerraum zusammenfassen. */
export function cleanText(v: unknown, max = 2000): string {
  if (v === null || v === undefined) return '';
  const s = decodeEntities(decodeEntities(String(v).replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, ' ')));
  return s.replace(/[\u0000-\u001f\u007f​]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}
/** Mehrzeiliger Text (Notizen): Zeilenumbrüche bleiben. */
export function cleanBlock(v: unknown, max = 20000): string {
  if (v === null || v === undefined) return '';
  const s = decodeEntities(decodeEntities(String(v).replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|li|h\d)>/gi, '\n').replace(/<[^>]+>/g, ' ')));
  return s.replace(/\r\n?/g, '\n').replace(/[\t  ]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, max);
}

export function httpUrlOrNull(v: unknown): string | null {
  if (typeof v !== 'string' || v.length > 2000) return null;
  try { const u = new URL(v.trim()); return /^https?:$/.test(u.protocol) ? u.toString() : null; } catch { return null; }
}

/** Zeilen aus String oder Array, Abschnitte mit „#“. Leere Zeilen fliegen raus. */
export function toLines(v: unknown, maxLines = 300): string[] {
  const arr: string[] = Array.isArray(v) ? v.flatMap((x) => (typeof x === 'string' ? x.split(/\r?\n/) : [String(x ?? '')])) : typeof v === 'string' ? v.split(/\r?\n/) : [];
  return arr.map((l) => cleanText(l, 1000)).filter(Boolean).slice(0, maxLines);
}

const clampInt = (v: unknown, lo: number, hi: number): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? parseFloat(v.replace(',', '.')) : NaN;
  return isFinite(n) && n >= lo ? Math.min(hi, Math.round(n)) : null;
};

/** Bringt beliebige Eingaben (Import, API, MCP) in eine saubere, begrenzte Form. */
export function sanitizeRecipe(r: Partial<RecipeData>): RecipeData {
  const nutrition: Nutrition = {};
  for (const k of NUTRITION_KEYS) { const v = cleanText(r.nutrition?.[k], 40); if (v) nutrition[k] = v; }
  const tags = [...new Set((r.tags ?? []).map((t) => cleanText(t, 40)).filter(Boolean))].slice(0, 30);
  return {
    title: cleanText(r.title, 200) || 'Rezept',
    description: cleanBlock(r.description, 2000),
    servings: clampInt(r.servings, 1, 999),
    yieldText: cleanText(r.yieldText, 60),
    prepMin: clampInt(r.prepMin, 1, 60 * 24 * 14),
    cookMin: clampInt(r.cookMin, 1, 60 * 24 * 14),
    totalMin: clampInt(r.totalMin, 1, 60 * 24 * 30),
    ingredients: toLines(r.ingredients, 300),
    steps: toLines(r.steps, 200),
    notes: cleanBlock(r.notes, 20000),
    nutrition,
    tags,
    sourceUrl: httpUrlOrNull(r.sourceUrl),
    sourceName: cleanText(r.sourceName, 120),
    author: cleanText(r.author, 120),
    imageUrl: httpUrlOrNull(r.imageUrl),
    rating: clampInt(r.rating, 0, 5) ?? 0,
    favorite: !!r.favorite,
  };
}

export function hostName(url: string | null | undefined): string {
  if (!url) return '';
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; }
}

/** Gesamtzeit: angegeben oder Vorbereitung + Kochen */
export const totalTime = (r: Pick<RecipeData, 'prepMin' | 'cookMin' | 'totalMin'>): number | null => r.totalMin ?? (((r.prepMin ?? 0) + (r.cookMin ?? 0)) || null);
