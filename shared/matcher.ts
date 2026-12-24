import type { Catalog, CatalogItem } from './types';
import { normalize, stem, damerauLevenshtein, trigrams, foldUmlauts } from './normalize';

export type MatchReason = 'learned' | 'exact' | 'synonym' | 'stem' | 'prefix' | 'compound' | 'word' | 'fuzzy';

export interface MatchResult {
  item: CatalogItem;
  score: number;
  reason: MatchReason;
}

interface Entry {
  key: string; // normalisiert
  stemKey: string;
  folded: string;
  item: CatalogItem;
  primary: boolean; // Artikelname (de/en) statt Synonym
}

export interface MatcherOptions {
  /** gelernte Zuordnungen: normalisierte Eingabe -> Artikel-ID */
  learned?: Record<string, string>;
  /** Nutzungshäufigkeit je Artikel-ID (für die Rangfolge) */
  usage?: Record<string, number>;
}

/** Wörter, die vor einem Artikel stehen dürfen, ohne zum Namen zu gehören. */
const MODIFIERS = new Set(
  'bio frisch frische frischer frisches neu neue neues gross grosse grosser kleine klein kleiner viel etwas mehr noch extra paar ein eine einen einer der die das den vom von fuer zum zur mit ohne light zero vegan vegane veganer veganes glutenfrei laktosefrei regional tk tiefgekuehlt organic fresh some more'.split(' '),
);

export class Matcher {
  private entries: Entry[] = [];
  private byKey = new Map<string, Entry[]>();
  private byStem = new Map<string, Entry[]>();
  private byTrigram = new Map<string, Set<number>>();
  private byId = new Map<string, CatalogItem>();
  private learned: Record<string, string>;
  private usage: Record<string, number>;
  private icons = new Map<string, string | null>();

  constructor(items: CatalogItem[], opts: MatcherOptions = {}) {
    this.learned = opts.learned ?? {};
    this.usage = opts.usage ?? {};
    for (const it of items) {
      if (it.hidden) continue;
      this.byId.set(it.id, it);
      this.add(it.de, it, true);
      if (it.en) this.add(it.en, it, true);
      for (const s of it.s) this.add(s.replace(/\(.*?\)/g, ''), it, false);
    }
  }

  static fromCatalog(c: Catalog, opts?: MatcherOptions): Matcher {
    return new Matcher(c.items, opts);
  }

  setLearned(learned: Record<string, string>): void { this.learned = learned; this.icons.clear(); }
  setUsage(usage: Record<string, number>): void { this.usage = usage; this.icons.clear(); }
  get(id: string): CatalogItem | undefined { return this.byId.get(id); }

  private add(term: string, item: CatalogItem, primary: boolean): void {
    const key = normalize(term);
    if (!key) return;
    const e: Entry = { key, stemKey: stem(key), folded: foldUmlauts(key).replace(/ /g, ''), item, primary };
    const idx = this.entries.push(e) - 1;
    push(this.byKey, key, e);
    push(this.byStem, e.stemKey, e);
    for (const g of new Set(trigrams(e.folded))) {
      let s = this.byTrigram.get(g);
      if (!s) this.byTrigram.set(g, (s = new Set()));
      s.add(idx);
    }
  }

  /** Bester Treffer oder undefined, wenn nichts ausreichend sicher passt. */
  best(query: string, minScore = 0.6): MatchResult | undefined {
    const r = this.search(query, 1)[0];
    return r && r.score >= minScore ? r : undefined;
  }

  /** Gerankte Vorschläge während der Eingabe. */
  search(query: string, limit = 12): MatchResult[] {
    const q = normalize(query);
    if (!q) return [];
    const results = new Map<string, MatchResult>();
    const offer = (item: CatalogItem, score: number, reason: MatchReason) => {
      const bonus = Math.min(0.04, Math.log1p(this.usage[item.id] ?? 0) * 0.01);
      const s = Math.min(1, score + bonus);
      const prev = results.get(item.id);
      if (!prev || prev.score < s) results.set(item.id, { item, score: s, reason });
    };

    // 1. vom Konto gelernte Zuordnungen
    const learnedId = this.learned[q];
    if (learnedId && this.byId.has(learnedId)) offer(this.byId.get(learnedId)!, 1, 'learned');

    // 2. exakte Treffer
    for (const e of this.byKey.get(q) ?? []) offer(e.item, e.primary ? 0.98 : 0.95, e.primary ? 'exact' : 'synonym');

    // 3. Singular/Plural
    const qs = stem(q);
    for (const e of this.byStem.get(qs) ?? []) offer(e.item, e.primary ? 0.92 : 0.9, 'stem');

    const qf = foldUmlauts(q).replace(/ /g, '');
    const words = q.split(' ');

    // 4. einzelne Wörter ("frische Milch", "Milch fettarm")
    if (words.length > 1) {
      for (const w of words) {
        if (w.length < 3 || MODIFIERS.has(w)) continue;
        for (const e of this.byKey.get(w) ?? []) offer(e.item, 0.8, 'word');
        for (const e of this.byStem.get(stem(w)) ?? []) offer(e.item, 0.76, 'word');
      }
    }

    // 5. Präfix (Tippen) und Kompositum (Vollkorn|brot, Dinkel|brötchen)
    if (qf.length >= 2) {
      for (const e of this.entries) {
        const t = e.folded;
        if (t.length > qf.length && t.startsWith(qf)) {
          // Der Name des Artikels schlägt ein Synonym: „karto“ meint Kartoffeln, nicht den Karton
          offer(e.item, Math.min(0.89, 0.55 + 0.35 * (qf.length / t.length) + (e.primary ? 0.12 : 0)), 'prefix');
        } else if (qf.length > t.length && t.length >= 3 && qf.endsWith(t)) {
          offer(e.item, 0.5 + 0.38 * (t.length / qf.length) + (e.primary ? 0.02 : 0), 'compound');
        } else if (qf.length > t.length + 1 && t.length >= 4 && qf.endsWith(stem(t).replace(/ /g, '')) && stem(t).length >= 4) {
          offer(e.item, 0.45 + 0.35 * (t.length / qf.length), 'compound');
        }
      }
    }

    // 6. Tippfehler: Trigramm-Kandidaten + Damerau-Levenshtein
    if (qf.length >= 3) {
      const counts = new Map<number, number>();
      for (const g of new Set(trigrams(qf))) {
        for (const idx of this.byTrigram.get(g) ?? []) counts.set(idx, (counts.get(idx) ?? 0) + 1);
      }
      const maxDist = qf.length <= 4 ? 1 : qf.length <= 8 ? 2 : 3;
      const cands = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 80);
      for (const [idx] of cands) {
        const e = this.entries[idx];
        const d = damerauLevenshtein(qf, e.folded, maxDist);
        if (d <= maxDist) {
          offer(e.item, 0.88 - (d / Math.max(qf.length, e.folded.length)) * 0.7 + (e.primary ? 0.02 : 0), 'fuzzy');
        }
        // Tippfehler im Präfix beim Tippen
        if (qf.length >= 4 && e.folded.length > qf.length) {
          const pd = damerauLevenshtein(qf, e.folded.slice(0, qf.length), 1);
          if (pd === 1) offer(e.item, 0.5 + 0.2 * (qf.length / e.folded.length), 'fuzzy');
        }
      }
    }

    return [...results.values()]
      .sort((a, b) => b.score - a.score || (this.usage[b.item.id] ?? 0) - (this.usage[a.item.id] ?? 0) || a.item.de.length - b.item.de.length)
      .slice(0, limit);
  }

  /** Bestes Icon für einen freien Artikelnamen (für eigene Artikel). */
  guessIcon(name: string, fallback = 'basket'): string {
    // Teuer (unscharfe Suche über den ganzen Katalog) und beim Zeichnen einer Liste ständig gefragt: Ergebnis merken
    let icon = this.icons.get(name);
    if (icon === undefined) {
      icon = this.best(name, 0.5)?.item.i ?? null;
      if (this.icons.size > 2000) this.icons.clear();
      this.icons.set(name, icon);
    }
    return icon ?? fallback;
  }
}

function push<K, V>(m: Map<K, V[]>, k: K, v: V): void {
  const a = m.get(k);
  if (a) a.push(v);
  else m.set(k, [v]);
}
