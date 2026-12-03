// Drei kurze Fragen beim ersten Einkauf in einem Laden (PLAN.md „Ladenvorlagen“). Jede Antwort verschiebt einen ganzen
// Block von Bereichen in der Reihenfolge des Ladens. Reine Logik, damit sie sich ohne DOM testen lässt.

export type BakeryAnswer = 'entrance' | 'checkout' | 'none';
export type DrinksAnswer = 'first' | 'last';
export type FrozenAnswer = 'middle' | 'end';
export interface StoreAnswers { bakery?: BakeryAnswer; drinks?: DrinksAnswer; frozen?: FrozenAnswer }

export const BAKERY = ['bread'];
export const DRINKS = ['beverages', 'alcohol'];
export const FROZEN = ['frozen'];

export const QUESTIONS = [
  { id: 'bakery', options: ['entrance', 'checkout', 'none'] },
  { id: 'drinks', options: ['first', 'last'] },
  { id: 'frozen', options: ['middle', 'end'] },
] as const;
export type QuestionId = (typeof QUESTIONS)[number]['id'];

const without = (order: string[], block: string[]) => order.filter((c) => !block.includes(c));
const present = (order: string[], block: string[]) => block.filter((c) => order.includes(c));

/** Block ganz nach vorn oder ganz nach hinten */
function moveBlock(order: string[], block: string[], to: 'front' | 'back'): string[] {
  const b = present(order, block);
  if (!b.length) return order;
  const rest = without(order, block);
  return to === 'front' ? [...b, ...rest] : [...rest, ...b];
}

/** Block in die Mitte der übrigen Bereiche setzen */
function moveToMiddle(order: string[], block: string[]): string[] {
  const b = present(order, block);
  if (!b.length) return order;
  const rest = without(order, block);
  const at = Math.floor(rest.length / 2);
  return [...rest.slice(0, at), ...b, ...rest.slice(at)];
}

/**
 * Wendet die Antworten auf die Reihenfolge an. Nicht beantwortete (übersprungene) Fragen ändern nichts.
 * Reihenfolge der Schritte: erst Tiefkühl, dann Getränke, dann Bäcker – so behalten „Getränke zuletzt“ und
 * „Bäcker bei den Kassen“ ihre Randlage, wenn beides gewählt wird (Getränke vor dem Bäcker, Kasse ganz am Ende).
 */
export function applyStoreAnswers(order: string[], a: StoreAnswers): string[] {
  let o = [...order];
  if (a.frozen === 'middle') o = moveToMiddle(o, FROZEN);
  else if (a.frozen === 'end') o = moveBlock(o, FROZEN, 'back');
  if (a.drinks === 'first') o = moveBlock(o, DRINKS, 'front');
  else if (a.drinks === 'last') o = moveBlock(o, DRINKS, 'back');
  if (a.bakery === 'entrance') o = moveBlock(o, BAKERY, 'front');
  else if (a.bakery === 'checkout') o = moveBlock(o, BAKERY, 'back');
  return o;
}

const key = (storeId: string) => `kiepe.shopAsked.${storeId}`;
/** Wurden die Fragen für diesen Laden schon gestellt? (pro Laden gemerkt, danach nie wieder) */
export function wasAsked(storeId: string, ls: Pick<Storage, 'getItem'> = localStorage): boolean {
  try { return ls.getItem(key(storeId)) === '1'; } catch { return true; }
}
export function markAsked(storeId: string, ls: Pick<Storage, 'setItem'> = localStorage) {
  try { ls.setItem(key(storeId), '1'); } catch { /* ignorieren */ }
}

// ---------- Kundenkarte zum Laden ----------
export interface Card { id: string; name: string; code: string; format: 'ean13' | 'code128' | 'qr'; color: string; note: string }
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9äöüß]+/g, ' ').trim();
/** Karten, deren Name zum Laden passt, zuerst */
export function sortCardsFor(cards: Card[], storeName: string): Card[] {
  const s = norm(storeName);
  const hit = (c: Card) => { const n = norm(c.name); return !!n && !!s && (s.includes(n) || n.includes(s) || s.split(' ')[0] === n.split(' ')[0]); };
  return [...cards.filter(hit), ...cards.filter((c) => !hit(c))];
}
