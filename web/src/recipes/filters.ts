// Schnellfilter der Bibliothek: Schnell, Vegetarisch, Lange her. Reine Funktionen, damit sie sich testen lassen.
import { totalTime } from '../../../shared/recipe/model';

export type QuickFilter = 'all' | 'fast' | 'veg' | 'old' | 'season' | 'cook';
export const QUICK_MINUTES = 30;
export const OLD_DAYS = 60;

/** Wörter in Bild-IDs (data/ingredients), die Fleisch oder Fisch bedeuten. Ausgenommen: pflanzliche Ersatzprodukte und Austernpilze. */
const MEAT_WORDS = new Set(('beef pork chicken lamb mutton turkey duck goose veal rabbit venison boar bacon ham prosciutto pancetta speck sausage salami chorizo mince meat meatballs patty ribs brisket liver kidney tongue ' +
  'gelatin gelatine lard lardo schmalz salmon tuna shrimp shrimps prawn prawns cod trout herring anchovy anchovies sardine sardines mackerel haddock pollock halibut carp fish crab lobster mussel mussels squid calamari octopus ' +
  'oyster oysters scallop scallops clam clams caviar roe surimi eel monkfish swordfish redfish whitefish crayfish cuttlefish').split(' '));
const NOT_MEAT = new Set(['plant', 'vegan', 'king', 'veggie']);
const isMeatId = (id: string): boolean => {
  const tokens = id.split('-');
  if (tokens.some((t) => NOT_MEAT.has(t))) return false;
  return tokens.some((t) => MEAT_WORDS.has(t) || (t.length > 5 && t.endsWith('wurst')) || (t.length > 5 && t.endsWith('steak') && t !== 'beefsteak'));
};
const VEG_TAG = /vegetar|vegan|veggie/i;

export const isQuick = (r: { prepMin: number | null; cookMin: number | null; totalMin: number | null }): boolean => {
  const t = totalTime(r);
  return t !== null && t < QUICK_MINUTES;
};

/** Lange nicht gekocht (oder noch nie): letzte Zubereitung länger als `days` her. */
export const isOld = (r: { lastCookedAt: number | null }, now = Date.now(), days = OLD_DAYS): boolean => !r.lastCookedAt || now - r.lastCookedAt > days * 864e5;

/** Vegetarisch laut Tag oder, wenn kein Tag es sagt, wenn keine erkannte Zutat Fleisch oder Fisch ist. */
export const isVegetarian = (tags: string[], ingredientIds: Array<string | null>): boolean =>
  tags.some((t) => VEG_TAG.test(t)) || !ingredientIds.some((id) => !!id && isMeatId(id));
