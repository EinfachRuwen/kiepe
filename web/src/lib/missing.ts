/**
 * „Es fehlt …“ auf Heute (docs/konzept/KONZEPT.md §4): Eine Zutat fehlt, wenn sie nicht schon offen auf einer Liste steht,
 * nicht im Vorrat ist und keine Grundzutat ist (Salz, Wasser, Pfeffer, Öl).
 */
import { normalize } from '../../../shared/normalize';
import { isStaple, parseIngredient, type Ingredient } from '../../../shared/recipe/ingredient';

export interface HaveItem { name: string; catalogId?: string | null }

/** Menge der Namen und Katalog-IDs, die schon da sind (offene Listenartikel). */
export function haveSet(items: HaveItem[]): Set<string> {
  const s = new Set<string>();
  for (const it of items) {
    s.add(normalize(it.name));
    if (it.catalogId) s.add(`c:${it.catalogId}`);
  }
  return s;
}

/** Speiseöle zählen wie „Öl“ als Grundzutat (Olivenöl, Rapsöl …). */
const isOil = (name: string) => /^(?:[\p{L}]+öl|(?:olive|vegetable|canola|sunflower) oil)$/iu.test(name.trim());
const clean = (n: string) => n.replace(/\[\[|\]\]/g, '').trim();

/** Zutaten, die noch besorgt werden müssen, ohne Doppelte und ohne Zwischenüberschriften. */
export function missingIngredients(
  lines: string[],
  have: Set<string>,
  opts: { inPantry?: (ing: Ingredient) => boolean; catalogId?: (name: string) => string | null } = {},
): Ingredient[] {
  const out: Ingredient[] = [];
  const seen = new Set<string>();
  for (const line of lines) {
    const ing = parseIngredient(line);
    if (ing.section || ing.optional || isStaple(ing) || isOil(clean(ing.name))) continue;
    const name = clean(ing.name);
    const key = normalize(name);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    if (have.has(key)) continue;
    const cid = opts.catalogId?.(name);
    if (cid && have.has(`c:${cid}`)) continue;
    if (opts.inPantry?.(ing)) continue;
    out.push({ ...ing, name });
  }
  return out;
}
