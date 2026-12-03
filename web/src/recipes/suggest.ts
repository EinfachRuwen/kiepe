// Vorschläge für freie Tage im Wochenzettel: ohne KI, mit einer Punktzahl pro Rezept (KONZEPT §10).
import { ingredientKey, isStaple, parseIngredient, type Ingredient } from '../../../shared/recipe/ingredient';
import { hasSeason, inSeason } from '../../../shared/seasons';

export interface SuggestRecipe {
  id: string; title: string; tags: string[]; ingredients: string[]; steps: string[];
  prepMin: number | null; cookMin: number | null; totalMin: number | null;
  rating: number; favorite: boolean; lastCookedAt: number | null;
}
export interface SuggestContext {
  /** Tag (JJJJ-MM-TT), für den vorgeschlagen wird */
  day: string;
  /** „jetzt“ in Millisekunden, für „lange nicht gekocht“ */
  now: number;
  /** Rezepte, die diese Woche schon eingeplant sind (auch frei gewählte Vorschläge dieser Runde) */
  planned: SuggestRecipe[];
  /** Ist die Zutat im Vorrat oder schon auf der Einkaufsliste? */
  has?: (ing: Ingredient) => boolean;
  /** Monat 1-12 und Zuordnung Zutatenname → Bild-ID: schaltet den Saison-Faktor ein */
  month?: number;
  idOf?: (name: string) => string | null;
}

const DAY = 864e5;
/** Für den Abend ungeeignet: Backwerk, Desserts, Getränke, Grundteige. */
const NOT_DINNER = /(kuchen|torte|muffin|plätzchen|plaetzchen|keks|cookie|cake|dessert|nachtisch|likör|likoer|punsch|smoothie|marinade|dip\b|aioli|teig\b|teig$|grundrezept|brötchen|broetchen|brot\b|gebäck|gebaeck|kipferl|busserl|creme\b|mousse|eis\b|süß|suess|frühstück|fruehstueck)/i;

const timeOf = (r: SuggestRecipe) => r.totalMin ?? ((r.prepMin ?? 0) + (r.cookMin ?? 0) || null);
const parsed = (r: Pick<SuggestRecipe, 'ingredients'>) => r.ingredients.map(parseIngredient).filter((g) => !g.section);
/** Zutaten ohne Grundzutaten (Salz, Öl, Wasser …). */
const EXTRA_STAPLE = /^(ol|\w*ol|mehl|butter|essig|bruhe|gemusebruhe)$/;
const core = (r: Pick<SuggestRecipe, 'ingredients'>) => parsed(r).filter((g) => !isStaple(g) && !EXTRA_STAPLE.test(keyOf(g)));
const keyOf = (g: Ingredient) => ingredientKey(g.name).split(' ').slice(-1)[0] ?? '';
/** Hauptzutat: die erste Zutat, die keine Grundzutat ist. */
export function mainIngredient(r: SuggestRecipe): string | null {
  const g = core(r)[0];
  return g ? keyOf(g) : null;
}
export const isWeekday = (day: string) => { const d = new Date(`${day}T12:00:00`).getDay(); return d >= 1 && d <= 5; };

/** Kann das Rezept überhaupt als Abendessen vorgeschlagen werden? */
export function isCandidate(r: SuggestRecipe): boolean {
  return r.ingredients.length > 0 && r.steps.length > 0 && !NOT_DINNER.test(`${r.title} ${r.tags.join(' ')}`);
}

/** Punktzahl eines Rezepts für einen Tag. Höher ist besser. */
export function scoreRecipe(r: SuggestRecipe, ctx: SuggestContext): number {
  let s = 0;
  // lange nicht gekocht: nie gekocht zählt wie rund zwei Monate her
  const since = r.lastCookedAt ? Math.max(0, (ctx.now - r.lastCookedAt) / DAY) : 60;
  s += Math.min(3, since / 20);
  if (since < 7) s -= 3;
  // schnell an Wochentagen, am Wochenende darf es aufwendiger sein
  const t = timeOf(r);
  if (isWeekday(ctx.day)) { if (t !== null && t <= 30) s += 2; else if (t !== null && t > 60) s -= 1; }
  else if (t !== null && t >= 45) s += 0.5;
  // Bewertung und Lieblinge
  s += Math.max(0, r.rating) * 0.6 + (r.favorite ? 1 : 0);
  // gleiche Hauptzutat schon diese Woche: abwerten; geteilte Zutaten: weniger Reste
  const main = mainIngredient(r);
  const weekMains = new Set(ctx.planned.map(mainIngredient).filter(Boolean));
  if (main && weekMains.has(main)) s -= 3;
  const weekKeys = new Set(ctx.planned.flatMap((p) => core(p).map(keyOf)));
  const mine = core(r);
  s += Math.min(1.5, mine.filter((g) => weekKeys.has(keyOf(g))).length * 0.3);
  // Vorrat und Liste
  if (ctx.has && mine.length) s += (mine.filter((g) => ctx.has!(g)).length / mine.length) * 2;
  // Saison: Zutaten, die gerade Saison haben, zählen; außerhalb der Saison nur ein kleiner Abzug
  if (ctx.month && ctx.idOf) { const n = seasonCounts(r, ctx.idOf, ctx.month); s += Math.min(2, n.in * 0.8) - Math.min(1, n.out * 0.4); }
  return s;
}

/** Wie viele Zutaten (ohne Grundzutaten) haben im Monat Saison („in“) bzw. haben einen Saisoneintrag, aber gerade keine („out“)? */
export function seasonCounts(r: Pick<SuggestRecipe, 'ingredients'>, idOf: (name: string) => string | null, month: number): { in: number; out: number; ids: string[] } {
  const ids = new Set<string>();
  for (const g of core(r as SuggestRecipe)) { const id = idOf(g.name.replace(/\[\[|\]\]/g, '')); if (id && hasSeason(id)) ids.add(id); }
  const inIds = [...ids].filter((id) => inSeason(id, month));
  return { in: inIds.length, out: ids.size - inIds.length, ids: inIds };
}

export interface Availability { total: number; have: number; missing: string[]; share: number }
/** Anteil der vorhandenen Zutaten (Grundzutaten zählen nicht mit). Ohne Zutaten gilt alles als da. */
export function availability(r: Pick<SuggestRecipe, 'ingredients'>, has: (ing: Ingredient) => boolean): Availability {
  const seen = new Set<string>();
  const missing: string[] = [];
  let total = 0;
  for (const g of core(r as SuggestRecipe)) {
    if (g.optional) continue;
    const k = ingredientKey(g.name);
    if (!k || seen.has(k)) continue;
    seen.add(k);
    total++;
    if (!has(g)) missing.push(g.name.replace(/\[\[|\]\]/g, '').trim());
  }
  return { total, have: total - missing.length, missing, share: total ? (total - missing.length) / total : 1 };
}
/** Reihenfolge für „Was kann ich kochen?“: größter Anteil zuerst, dann weniger fehlende, dann Bewertung und lange nicht gekocht. */
export function cmpAvailability(a: { av: Availability; r: SuggestRecipe }, b: { av: Availability; r: SuggestRecipe }): number {
  return b.av.share - a.av.share || a.av.missing.length - b.av.missing.length || b.r.rating - a.r.rating || (a.r.lastCookedAt ?? 0) - (b.r.lastCookedAt ?? 0) || a.r.title.localeCompare(b.r.title);
}

/**
 * Je freiem Tag ein Vorschlag. Die Tage werden der Reihe nach vergeben; jede Wahl zählt für die
 * folgenden Tage als „diese Woche schon“, so wiederholt sich keine Hauptzutat. Ergebnis ist deterministisch.
 */
export function suggestForDays<T extends SuggestRecipe>(days: string[], recipes: T[], base: Omit<SuggestContext, 'day'>): Map<string, T> {
  const out = new Map<string, T>();
  const planned = [...base.planned];
  const used = new Set(planned.map((p) => p.id));
  const pool = recipes.filter((r) => isCandidate(r) && !used.has(r.id));
  for (const day of days) {
    let best: T | null = null;
    let bestScore = -Infinity;
    for (const r of pool) {
      if (used.has(r.id)) continue;
      const sc = scoreRecipe(r, { ...base, day, planned });
      if (sc > bestScore || (sc === bestScore && best && r.id < best.id)) { best = r; bestScore = sc; }
    }
    if (!best) break;
    out.set(day, best);
    used.add(best.id);
    planned.push(best);
  }
  return out;
}

/** Anzahl verschiedener Zutaten für die geplanten Rezepte: gleiche zusammengerechnet, Grundzutaten und Vorrat abgezogen. */
export function weekIngredientCount(recipes: Array<Pick<SuggestRecipe, 'ingredients'>>, has?: (ing: Ingredient) => boolean): number {
  const keys = new Set<string>();
  for (const r of recipes) {
    for (const g of parsed(r as SuggestRecipe)) {
      if (isStaple(g) || EXTRA_STAPLE.test(keyOf(g)) || has?.(g)) continue;
      keys.add(ingredientKey(g.name));
    }
  }
  return keys.size;
}
