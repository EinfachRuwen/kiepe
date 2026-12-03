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

const decodeEntities = (s: string): string => s
  .replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'").replace(/&lt;/gi, '<').replace(/&gt;/gi, '>')
  .replace(/&frac12;/gi, '½').replace(/&frac14;/gi, '¼').replace(/&frac34;/gi, '¾').replace(/&deg;/gi, '°').replace(/&ndash;/gi, '–').replace(/&mdash;/gi, '—')
  .replace(/&hellip;/gi, '…').replace(/&(?:bdquo|ldquo|rdquo);/gi, '"').replace(/&(?:lsquo|rsquo|sbquo);/gi, "'")
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Math.min(parseInt(n, 10), 0x10ffff)))
  .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(Math.min(parseInt(n, 16), 0x10ffff)));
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
