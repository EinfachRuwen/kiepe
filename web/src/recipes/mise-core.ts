// Mise en place: aus den erkannten Zutaten eines Rezepts ein Bild aus freigestellten Zutatenbildern auslegen.
// Reine Logik ohne Oberfläche (testbar, auch fürs PDF): Auswahl nach Bedeutung, feste Kompositionen, Farbton.
import { parseIngredient, type Ingredient } from '../../../shared/recipe/ingredient';

/** Höchstens so viele Zutaten kommen ins Bild. */
export const MISE_MAX = 7;

/** Grundzutaten, die man nicht als Bild auslegt (Bild-IDs). */
const BASIC = /^(salt|water|ice|sugar|(?:\w+-)*oil|pepper(?:-.*)?|baking-powder|baking-soda|yeast|vinegar)$/;

export interface MiseItem { id: string; /** Mitte in Prozent der Breite bzw. Höhe */ x: number; y: number; /** Kantenlänge in Prozent der kürzeren Seite */ size: number; /** Drehung in Grad */ rot: number }
type Slot = [x: number, y: number, size: number, rot: number];

/**
 * Sechs feste Kompositionen mit je sieben Plätzen. Platz 0 gehört der wichtigsten Zutat; jede Teilfolge
 * (die ersten 2, 3, 4 … Plätze) ist für sich ausgewogen, damit auch Rezepte mit wenigen Zutaten ruhig aussehen.
 */
export const MISE_COMPOSITIONS: Slot[][] = [
  [[50, 50, 46, -4], [22, 26, 30, 8], [78, 28, 32, -8], [24, 76, 30, 6], [78, 74, 32, -6], [50, 14, 22, 5], [50, 87, 22, -3]],
  [[38, 46, 44, 6], [74, 30, 32, -7], [70, 72, 34, 9], [22, 80, 26, -5], [20, 18, 26, 4], [90, 52, 18, -10], [52, 88, 20, 7]],
  [[30, 56, 44, -6], [70, 56, 40, 5], [50, 20, 28, -4], [50, 87, 24, 8], [14, 22, 20, 10], [88, 22, 22, -8], [86, 86, 20, 5]],
  [[34, 50, 52, -3], [78, 24, 28, 9], [80, 52, 26, -6], [78, 80, 28, 5], [16, 14, 18, -8], [52, 88, 20, 6], [14, 88, 18, 4]],
  [[50, 50, 38, 0], [22, 24, 28, -9], [78, 24, 28, 7], [22, 78, 28, 6], [78, 78, 28, -7], [50, 12, 18, 3], [50, 88, 18, -4]],
  [[60, 44, 46, 7], [24, 34, 30, -6], [30, 76, 32, 5], [80, 80, 26, -9], [84, 16, 22, 6], [50, 91, 18, -3], [11, 10, 18, 8]],
];

/** Kleiner, stabiler Hash (FNV-1a) der Rezept-ID. */
export function miseHash(seed: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) { h ^= seed.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}
export const miseCompositionIndex = (seed: string) => miseHash(seed) % MISE_COMPOSITIONS.length;

/** Ungefähres Gewicht einer Zutatenzeile (g/ml; Stück und Löffel grob geschätzt). */
function weight(g: Ingredient): number {
  if (g.amount === undefined) return 25;
  const a = g.amountMax ? (g.amount + g.amountMax) / 2 : g.amount;
  switch (g.unit) {
    case 'g': case 'ml': return a;
    case 'kg': case 'l': return a * 1000;
    case 'dl': return a * 100;
    case 'cl': return a * 10;
    case 'tbsp': return a * 15;
    case 'tsp': return a * 5;
    case 'oz': return a * 28;
    case 'lb': return a * 450;
    case 'cup': case 'tasse': return a * 200;
    case 'prise': case 'msp': case 'dash': case 'drop': return a;
    case 'bunch': return a * 30;
    case 'clove': return a * 5;
    default: return a * 60;
  }
}

/**
 * Bild-IDs der wichtigsten Zutaten: ohne Grundzutaten, ohne Doppelte, nach Reihenfolge und Menge sortiert.
 * `match` ordnet einen Zutatennamen einer Bild-ID zu (oder null).
 */
export function pickMiseIds(lines: Array<string | Ingredient>, match: (name: string) => string | null, max = MISE_MAX): string[] {
  const best = new Map<string, number>();
  let n = 0;
  for (const line of lines) {
    const g = typeof line === 'string' ? parseIngredient(line) : line;
    if (g.section) continue;
    const idx = n++;
    const id = match(g.name);
    if (!id || BASIC.test(id)) continue;
    const score = 1 / (1 + idx * 0.5) + 0.7 * Math.min(1, weight(g) / 500);
    if (score > (best.get(id) ?? -1)) best.set(id, score);
  }
  return [...best.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, max).map(([id]) => id);
}

/** Auslegung: dieselbe Rezept-ID ergibt immer dieselbe Komposition. */
export function composeMise(seed: string, ids: string[]): MiseItem[] {
  const comp = MISE_COMPOSITIONS[miseCompositionIndex(seed)];
  return ids.slice(0, MISE_MAX).map((id, i) => ({ id, x: comp[i][0], y: comp[i][1], size: comp[i][2], rot: comp[i][3] }));
}

/** Farbton der getönten Fläche aus der Hauptzutat (Bild-ID-Präfix → Farbton in OKLCH). */
const HUES: Array<[RegExp, number]> = [
  [/^(tomato|ketchup|cherry-tomato|bell-pepper-red|chili|chilli|red-onion|radish|beet|cranberr|raspberr|strawberr|cherr|pomegranate|apple-red)/, 38],
  [/^(carrot|pumpkin|squash|orange|sweet-potato|apricot|peach|mango|papaya|curry|turmeric|paprika|saffron|lentils-red|clementine|tangerine)/, 62],
  [/^(banana|lemon|corn|pineapple|egg|butter|cheese|cheddar|gouda|emmental|honey|mustard|polenta|pasta|spaghetti|penne|noodle|flour|bread|rice|basmati|couscous|bulgur|oat|potato|parmesan|mozzarella|feta|cream|milk|yogh?urt|quark|tofu)/, 90],
  [/^(basil|parsley|dill|coriander|cilantro|mint|chive|thyme|rosemary|sage|oregano|spinach|lettuce|arugula|rocket|kale|cabbage|broccoli|zucchini|courgette|cucumber|celery|leek|pea|bean|asparagus|lime|avocado|olive|kiwi|pepper-green|bell-pepper-green|herb)/, 142],
  [/^(salmon|tuna|shrimp|prawn|cod|trout|herring|fish|crab|lobster|mussel|squid|oyster|scallop|anchov|sardine|mackerel|blueberr|plum|grape|eggplant|aubergine|red-cabbage)/, 235],
  [/^(chocolate|cocoa|coffee|chestnut|walnut|hazelnut|almond|mushroom|beef|pork|chicken|lamb|turkey|duck|bacon|ham|sausage|steak|mince|soy)/, 52],
];
export function miseHue(ids: string[]): number {
  for (const id of ids) for (const [re, hue] of HUES) if (re.test(id)) return hue;
  return 82;
}

/** Bild-ID aus einer Bildadresse (/ingredients/<id>.webp). */
export const ingredientIdFromUrl = (url: string | null): string | null => url?.match(/\/ingredients\/([^/]+)\.webp$/)?.[1] ?? null;
