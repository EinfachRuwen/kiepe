/** Suche, Filter (auch für intelligente Ordner) und Sortierung – gemeinsam für App und MCP. */
import { totalTime } from './model';

export interface Searchable {
  id: string; title: string; description?: string; ingredients: string[]; steps?: string[]; tags: string[]; notes?: string; sourceName?: string; sourceUrl?: string | null;
  prepMin: number | null; cookMin: number | null; totalMin: number | null; rating: number; favorite: boolean; cookedCount: number; lastCookedAt: number | null; createdAt: number; updatedAt: number;
}
export interface FolderRule { tags?: string[]; anyTags?: boolean; maxMinutes?: number; minRating?: number; favorite?: boolean; query?: string; notCookedDays?: number; neverCooked?: boolean }
export type SortMode = 'recent' | 'title' | 'cooked' | 'lastCooked' | 'time' | 'rating' | 'added';

/** Groß/klein, Akzente und Umlaut-Schreibweisen egal: „Crème“ = „creme“, „Käse“ = „kaese“. */
export function fold(s: string): string {
  return s.toLowerCase().replace(/ß/g, 'ss').replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim();
}

/** „Nudeln "ohne Ei" -sahne tag:schnell“: Begriffe (alle müssen passen), Phrasen in Anführungszeichen, Ausschluss mit Minus. */
export function parseQuery(q: string): { terms: string[]; not: string[]; tags: string[] } {
  const out = { terms: [] as string[], not: [] as string[], tags: [] as string[] };
  for (const m of q.matchAll(/(-?)(?:"([^"]+)"|„([^“”"]+)[“”"]|(\S+))/g)) {
    const neg = m[1] === '-';
    let v = (m[2] ?? m[3] ?? m[4] ?? '').trim();
    if (!v) continue;
    if (/^(tag|#):?/i.test(v) && !m[2] && !m[3]) { v = v.replace(/^(tag:|#)/i, ''); if (v) out.tags.push(fold(v)); continue; }
    (neg ? out.not : out.terms).push(fold(v));
  }
  return out;
}

const haystack = new WeakMap<object, string>();
function hay(r: Searchable): string {
  let h = haystack.get(r);
  if (!h) {
    h = fold([r.title, r.title, r.tags.join(' '), r.ingredients.join(' '), r.description ?? '', r.notes ?? '', r.sourceName ?? '', r.sourceUrl ?? ''].join(' \n '));
    haystack.set(r, h);
  }
  return h;
}

export function matchQuery(r: Searchable, q: string): boolean {
  if (!q.trim()) return true;
  const p = parseQuery(q);
  const h = hay(r);
  const tags = r.tags.map(fold);
  return p.terms.every((t) => h.includes(t)) && !p.not.some((t) => h.includes(t)) && p.tags.every((t) => tags.includes(t));
}

/** Trefferqualität für die Sortierung bei aktiver Suche (Titel vor Zutaten vor Notizen). */
export function score(r: Searchable, q: string): number {
  const p = parseQuery(q);
  const title = fold(r.title);
  let s = 0;
  for (const t of p.terms) {
    if (title.startsWith(t)) s += 6;
    else if (title.includes(t)) s += 4;
    else if (r.tags.some((x) => fold(x).includes(t))) s += 3;
    else if (r.ingredients.some((x) => fold(x).includes(t))) s += 2;
    else s += 1;
  }
  return s;
}

export function matchRule(r: Searchable, rule: FolderRule | null | undefined, now = Date.now()): boolean {
  if (!rule) return true;
  if (rule.favorite && !r.favorite) return false;
  if (rule.minRating && r.rating < rule.minRating) return false;
  if (rule.maxMinutes) { const t = totalTime(r); if (!t || t > rule.maxMinutes) return false; }
  if (rule.neverCooked && r.cookedCount > 0) return false;
  if (rule.notCookedDays && r.lastCookedAt && now - r.lastCookedAt < rule.notCookedDays * 864e5) return false;
  if (rule.tags?.length) {
    const tags = r.tags.map(fold);
    const want = rule.tags.map(fold);
    if (rule.anyTags ? !want.some((t) => tags.includes(t)) : !want.every((t) => tags.includes(t))) return false;
  }
  if (rule.query && !matchQuery(r, rule.query)) return false;
  return true;
}

export function sortRecipes<T extends Searchable>(list: T[], mode: SortMode, lang = 'de'): T[] {
  const arr = [...list];
  const coll = new Intl.Collator(lang, { sensitivity: 'base', numeric: true });
  const cmp: Record<SortMode, (a: T, b: T) => number> = {
    recent: (a, b) => b.updatedAt - a.updatedAt,
    added: (a, b) => b.createdAt - a.createdAt,
    title: (a, b) => coll.compare(a.title, b.title),
    cooked: (a, b) => b.cookedCount - a.cookedCount || (b.lastCookedAt ?? 0) - (a.lastCookedAt ?? 0),
    lastCooked: (a, b) => (b.lastCookedAt ?? 0) - (a.lastCookedAt ?? 0),
    time: (a, b) => (totalTime(a) ?? 1e9) - (totalTime(b) ?? 1e9),
    rating: (a, b) => b.rating - a.rating || coll.compare(a.title, b.title),
  };
  return arr.sort(cmp[mode] ?? cmp.recent);
}

/** Tags mit Häufigkeit, für Filter-Chips und Vorschläge beim Bearbeiten. */
export function tagCounts(list: Searchable[]): Array<{ name: string; count: number }> {
  const m = new Map<string, { name: string; count: number }>();
  for (const r of list) for (const t of r.tags) {
    const k = fold(t);
    const e = m.get(k);
    if (e) e.count++; else m.set(k, { name: t, count: 1 });
  }
  return [...m.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}
