// Entdecken: Suche, Filter und Sortierung als reine Funktionen (testbar, ohne Oberfläche).

export interface DItem { title: string; link: string; image: string | null; date: number; feed: string; feedId?: string }
export type Sort = 'new' | 'old' | 'title' | 'blog';
export type Range = 'all' | '7' | '30';

export interface DState {
  q: string;
  /** Ausgewählte Blogs (IDs); leer = alle */
  feeds: string[];
  /** Gericht-Gruppe (nach Wörtern im Titel) oder null */
  cat: string | null;
  range: Range;
  imageOnly: boolean;
  onlyNew: boolean;
  hideSaved: boolean;
  /** Titel mit diesen Wörtern ausblenden, durch Komma getrennt */
  hideWords: string;
  sort: Sort;
}

export const DEFAULT_STATE: DState = { q: '', feeds: [], cat: null, range: 'all', imageOnly: false, onlyNew: false, hideSaved: false, hideWords: '', sort: 'new' };

/** Kleinschreibung ohne Akzente und Umlaute-Unterschiede („Käse“ = „kase“ = „Kaese“ wird nicht vermischt, aber „Café“ = „cafe“). */
export const norm = (s: string): string =>
  s.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').normalize('NFD').replace(/[\u0300-\u036f]/g, '');

/** Adresse zum Vergleichen: ohne Protokoll, www, Tracking, Anker und Schrägstrich am Ende. */
export function normLink(raw: string): string {
  try {
    const u = new URL(raw);
    for (const k of [...u.searchParams.keys()]) if (/^(utm_|mc_|fbclid|gclid|ref$)/i.test(k)) u.searchParams.delete(k);
    const q = u.searchParams.toString();
    return `${u.hostname.replace(/^www\./, '')}${u.pathname.replace(/\/+$/, '')}${q ? `?${q}` : ''}`.toLowerCase();
  } catch { return raw.trim().toLowerCase(); }
}

/** Gruppen nach Wörtern im Titel (deutsch und englisch). Sie raten nur nach dem Titel, nicht nach den Zutaten. */
export const CATEGORIES: Array<{ id: string; re: RegExp }> = [
  { id: 'breakfast', re: /fruehstueck|breakfast|brunch|porridge|overnight|muesli|granola|pancake|pfannkuchen|waffel|brot|broetchen|baguette|toast|bagel|aufstrich|smoothie/ },
  { id: 'soup', re: /suppe|eintopf|soup|stew|chowder|broth|bruehe|chili con|chili sin|\bdal\b|dhal|ramen|borschtsch/ },
  { id: 'pasta', re: /pasta|nudel|spaghetti|lasagne|gnocchi|penne|tagliatelle|ravioli|maultasche|spaetzle|noodle|mac and cheese|mac & cheese/ },
  { id: 'curry', re: /curry|tikka|masala|korma|thai|indisch|indian|\bwok|stir.?fry|\bpad thai|\breis|rice|risotto|pilaw|biryani/ },
  { id: 'veg', re: /vegan|vegetar|veggie|plant|tofu|tempeh|seitan|linsen|lentil|kichererbse|chickpea|bohnen/ },
  { id: 'oven', re: /ofen|blech|auflauf|gratin|baked|sheet.?pan|roast|geroestet|one.?pot|ein.?topf|schmor|traybake/ },
  { id: 'salad', re: /salat|salad|slaw|bowl/ },
  { id: 'bake', re: /kuchen|torte|cake|kekse|keks|cookie|plaetzchen|brownie|muffin|cupcake|gebaeck|tarte|\bpie\b|crumble|hefe|strudel|stollen|lebkuchen|schoko|dessert|nachtisch|\beis\b|pudding|mousse|cheesecake|baking|backen/ },
  { id: 'quick', re: /schnell|quick|15.?min|20.?min|30.?min|easy|einfach|5.?zutaten|ruckzuck|\bfix\b/ },
  { id: 'fish', re: /lachs|fisch|salmon|shrimp|garnele|thunfisch|tuna|\bcod\b|kabeljau|forelle|fish/ },
];

export const categoriesOf = (title: string): string[] => {
  const t = norm(title);
  return CATEGORIES.filter((c) => c.re.test(t)).map((c) => c.id);
};

/** Alle Suchwörter müssen im Titel oder Blognamen vorkommen. */
export function matchesQuery(i: DItem, q: string): boolean {
  const words = norm(q).split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const hay = norm(`${i.title} ${i.feed}`);
  return words.every((w) => hay.includes(w));
}

export const splitWords = (s: string): string[] => norm(s).split(/[,;\n]+/).map((w) => w.trim()).filter((w) => w.length >= 2);

export interface Ctx { now: number; saved: Set<string>; dismissed: Set<string>; since: number; showDismissed?: boolean }

export function isSaved(i: DItem, ctx: Ctx): boolean { return ctx.saved.has(normLink(i.link)); }
export function isFresh(i: DItem, ctx: Ctx): boolean { return i.date > 0 && i.date > ctx.since; }

/** Nur die Filter, die nicht Blog oder Gruppe betreffen. Damit lassen sich Zahlen an den Blog- und Gruppenknöpfen berechnen. */
export function baseFilter(items: DItem[], s: DState, ctx: Ctx): DItem[] {
  const hide = splitWords(s.hideWords);
  const maxAge = s.range === 'all' ? 0 : Number(s.range) * 864e5;
  return items.filter((i) => {
    if (!ctx.showDismissed && ctx.dismissed.has(normLink(i.link))) return false;
    if (!matchesQuery(i, s.q)) return false;
    if (s.imageOnly && !i.image) return false;
    if (maxAge && !(i.date > 0 && ctx.now - i.date <= maxAge)) return false;
    if (s.onlyNew && !isFresh(i, ctx)) return false;
    if (s.hideSaved && isSaved(i, ctx)) return false;
    if (hide.length) { const t = norm(i.title); if (hide.some((w) => t.includes(w))) return false; }
    return true;
  });
}

export function sortItems(items: DItem[], sort: Sort): DItem[] {
  const out = [...items];
  const byNew = (a: DItem, b: DItem) => (b.date || -1) - (a.date || -1);
  if (sort === 'old') out.sort((a, b) => (a.date || Infinity) - (b.date || Infinity));
  else if (sort === 'title') out.sort((a, b) => a.title.localeCompare(b.title, 'de', { sensitivity: 'base' }));
  else if (sort === 'blog') out.sort((a, b) => a.feed.localeCompare(b.feed, 'de', { sensitivity: 'base' }) || byNew(a, b));
  else out.sort(byNew);
  return out;
}

export function applyFilters(items: DItem[], s: DState, ctx: Ctx): DItem[] {
  let out = baseFilter(items, s, ctx);
  if (s.feeds.length) out = out.filter((i) => !!i.feedId && s.feeds.includes(i.feedId));
  if (s.cat) out = out.filter((i) => categoriesOf(i.title).includes(s.cat as string));
  return sortItems(out, s.sort);
}

/** Wie viele Filter aus dem Filterblatt gesetzt sind (Zahl am Knopf). Suche, Blogs und Gruppen sieht man direkt. */
export function sheetFilterCount(s: DState): number {
  return (s.range !== 'all' ? 1 : 0) + (s.imageOnly ? 1 : 0) + (s.onlyNew ? 1 : 0) + (s.hideSaved ? 1 : 0) + (splitWords(s.hideWords).length ? 1 : 0) + (s.sort !== 'new' ? 1 : 0);
}
export const anyFilter = (s: DState): boolean => !!s.q.trim() || s.feeds.length > 0 || !!s.cat || sheetFilterCount(s) > 0;

/** Blog an- oder abwählen, mehrere gleichzeitig möglich. */
export const toggleFeed = (feeds: string[], id: string): string[] => (feeds.includes(id) ? feeds.filter((f) => f !== id) : [...feeds, id]);

/** Abgewählte Blogs, die es nicht mehr gibt, aus der Auswahl nehmen. */
export const pruneFeeds = (sel: string[], existing: string[]): string[] => sel.filter((id) => existing.includes(id));
