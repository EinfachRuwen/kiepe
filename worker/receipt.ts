// Kassenbon: Bon-Kürzel verständlich machen, Positionen den Artikeln der Liste zuordnen, Preise speichern.
import type { Env } from './env';
import { itemKey } from './lists';
import { loadCatalog } from './catalog';
import { normalize } from '../shared/normalize';
import type { Matcher } from '../shared/matcher';
import { now } from './util';

/** Abkürzungen auf Bons (normalisiert, ohne Umlaute) -> ausgeschriebene Form. '' = weglassen. */
const ABBR: Record<string, string> = {
  gemues: 'gemuese', gem: 'gemuese', kart: 'kartoffeln', kartoff: 'kartoffeln', vollm: 'vollmilch', jog: 'joghurt', joghurt: 'joghurt',
  frischk: 'frischkaese', mozz: 'mozzarella', zwieb: 'zwiebeln', gurk: 'gurke', toma: 'tomaten', tomat: 'tomaten', bana: 'bananen',
  broetch: 'broetchen', schoko: 'schokolade', erdb: 'erdbeeren', paprik: 'paprika', hack: 'hackfleisch', hae: 'haehnchen', haehn: 'haehnchen',
  // Füllwörter, Packungsangaben und Qualitätsstufen
  h: '', tk: '', bio: '', stk: '', st: '', pck: '', pk: '', pkg: '', btl: '', fl: '', ds: '', eur: '', kl: '', gr: '', cl: '', mw: '', ew: '',
  vegan: '', natur: '', classic: '', ja: '', gut: '', favorital: '', milbona: '', rewe: '', edeka: '', kaufland: '', lidl: '', aldi: '',
};

/** Bon-Zeile zu einem Suchbegriff: „H-MILCH 1,5% 1L“ -> „milch“, „GEMUES.ZWIEBELN 500G“ -> „gemuese zwiebeln“. */
export function receiptQuery(raw: string): string {
  const s = raw
    .toLowerCase()
    .replace(/\d+(?:[.,]\d+)?\s*%/g, ' ') // Fettstufen
    .replace(/\b\d+(?:[.,]\d+)?\s*(?:x|kg|g|gr|ml|cl|l|ltr|stk|st|er|pk|pck)\b/g, ' ') // Mengen
    .replace(/\b\d+\s*x\b/g, ' ')
    .replace(/\b[a-z]?\d+[a-z]?\b/g, ' '); // Restzahlen, Artikelnummern
  const words = normalize(s).split(' ').filter(Boolean).map((w) => (w in ABBR ? ABBR[w] : w)).filter((w) => w.length > 1);
  return words.join(' ').trim();
}

export interface ReceiptItem { id: string; name: string; catalog_id: string | null; status: 'open' | 'done' }
export interface ReceiptMatch { itemId?: string; name: string; confidence: number }
export interface ReceiptInLine { text: string; priceCents: number; quantity?: number | null }

/** Ordnet Bon-Positionen den Artikeln der Liste zu. Gierig nach Sicherheit; jeder Artikel höchstens einmal. */
export function matchReceipt(lines: ReceiptInLine[], items: ReceiptItem[], matcher: Matcher): Array<ReceiptMatch | null> {
  const cat = new Map(items.map((i) => [i.id, i.catalog_id ?? matcher.best(i.name, 0.7)?.item.id ?? null]));
  const norms = new Map(items.map((i) => [i.id, normalize(i.name)]));
  const out: Array<ReceiptMatch | null> = lines.map(() => null);
  type Cand = { line: number; item: ReceiptItem; conf: number };
  const cands: Cand[] = [];
  const catalogOnly: Array<ReceiptMatch | null> = lines.map(() => null);
  lines.forEach((l, li) => {
    const q = receiptQuery(l.text);
    if (!q) return;
    const res = matcher.best(q, 0.6);
    for (const it of items) {
      const nm = norms.get(it.id)!;
      let conf = 0;
      if (res && cat.get(it.id) === res.item.id) conf = res.score;
      else if (nm && (q === nm || q.split(' ').includes(nm))) conf = 0.72;
      if (conf) cands.push({ line: li, item: it, conf: conf - (it.status === 'done' ? 0.01 : 0) });
    }
    if (res) catalogOnly[li] = { name: res.item.de, confidence: Math.round(res.score * 100) / 100 };
  });
  cands.sort((a, b) => b.conf - a.conf);
  const used = new Set<string>();
  for (const c of cands) {
    if (out[c.line] || used.has(c.item.id)) continue;
    used.add(c.item.id);
    out[c.line] = { itemId: c.item.id, name: c.item.name, confidence: Math.round(c.conf * 100) / 100 };
  }
  return out.map((m, i) => m ?? catalogOnly[i]);
}

export async function matchReceiptForList(env: Env, listId: string, lines: ReceiptInLine[]) {
  const catalog = await loadCatalog(env);
  // offene und gerade abgehakte Artikel (letzte 6 Stunden)
  const rows = await env.DB.prepare("SELECT id, name, catalog_id, status FROM list_items WHERE list_id = ? AND (status = 'open' OR done_at > ?) LIMIT 400")
    .bind(listId, now() - 6 * 3600_000).all<ReceiptItem>();
  return matchReceipt(lines, rows.results, catalog.matcher);
}

const DAY_MS = 864e5;

/**
 * Bekannte Preise für die App: je Artikel (norm und Katalog-ID) der letzte Preis pro Laden aus den letzten 180 Tagen.
 * Klein genug, um es einmal zu laden und auf der Liste, im Einkaufsmodus und beim Artikel zu nutzen.
 */
export async function knownPrices(env: Env, userId: string) {
  const since = now() - 180 * DAY_MS;
  const [bon, manual] = await Promise.all([
    env.DB.prepare('SELECT p.norm, p.catalog_id, s.name AS store, p.price_cents, p.bought_at FROM prices p LEFT JOIN stores s ON s.id = p.store_id WHERE p.user_id = ? AND p.bought_at > ? ORDER BY p.bought_at DESC LIMIT 4000').bind(userId, since).all<any>(),
    // von Hand an Artikeln eingetragene Preise landen beim Abhaken im Kaufverlauf: auch die zählen
    env.DB.prepare('SELECT p.name, p.catalog_id, s.name AS store, p.price_cents, p.purchased_at AS bought_at FROM purchases p LEFT JOIN stores s ON s.id = p.store_id WHERE p.list_id IN (SELECT list_id FROM list_members WHERE user_id = ?) AND p.receipt_id IS NULL AND p.price_cents > 0 AND p.purchased_at > ? ORDER BY p.purchased_at DESC LIMIT 2000').bind(userId, since).all<any>(),
  ]);
  const results = [...bon.results, ...manual.results.map((r) => ({ ...r, norm: itemKey(r.name) }))].sort((a, b) => b.bought_at - a.bought_at);
  type P = { s: string | null; c: number; d: string };
  const out: Record<string, P[]> = {};
  const add = (k: string, r: any) => {
    const a = (out[k] ??= []);
    if (a.length >= 5 || a.some((x) => x.s === (r.store ?? null))) return;
    a.push({ s: r.store ?? null, c: r.price_cents, d: new Date(r.bought_at).toISOString().slice(0, 10) });
  };
  for (const r of results) { add(`n:${r.norm}`, r); if (r.catalog_id) add(`c:${r.catalog_id}`, r); }
  return out;
}

/** Wo ist es günstiger? Artikel mit Preisen aus mindestens zwei Läden, sortiert nach möglicher Ersparnis. */
export async function storeComparison(env: Env, userId: string, limit = 10) {
  const known = await knownPrices(env, userId);
  const names = new Map((await env.DB.prepare('SELECT norm, name FROM prices WHERE user_id = ? AND bought_at > ? GROUP BY norm').bind(userId, now() - 180 * DAY_MS).all<{ norm: string; name: string }>()).results.map((r) => [r.norm, r.name]));
  return Object.entries(known)
    .filter(([k, a]) => k.startsWith('n:') && a.filter((x) => x.s).length >= 2)
    .map(([k, a]) => {
      const withStore = a.filter((x) => x.s).sort((x, y) => x.c - y.c);
      return { name: names.get(k.slice(2)) ?? k.slice(2), cheapest: withStore[0].s, cheapestCents: withStore[0].c, highestCents: withStore[withStore.length - 1].c, saveCents: withStore[withStore.length - 1].c - withStore[0].c, stores: withStore.map((x) => ({ store: x.s, cents: x.c, date: x.d })) };
    })
    .filter((x) => x.saveCents > 0)
    .sort((x, y) => y.saveCents - x.saveCents)
    .slice(0, limit);
}

export async function latestPrices(env: Env, userId: string, q: { name?: string; catalogId?: string }) {
  const norm = q.name ? itemKey(q.name) : '';
  const rows = await env.DB.prepare('SELECT store_id, name, price_cents, bought_at FROM prices WHERE user_id = ? AND (norm = ? OR (? != \'\' AND catalog_id = ?)) ORDER BY bought_at DESC LIMIT 60')
    .bind(userId, norm, q.catalogId ?? '', q.catalogId ?? '').all<{ store_id: string | null; name: string; price_cents: number; bought_at: number }>();
  const stores = new Map((await env.DB.prepare('SELECT id, name FROM stores WHERE user_id = ?').bind(userId).all<{ id: string; name: string }>()).results.map((s) => [s.id, s.name]));
  const seen = new Set<string>();
  const prices = [];
  for (const r of rows.results) {
    const k = r.store_id ?? '';
    if (seen.has(k)) continue;
    seen.add(k);
    prices.push({ storeId: r.store_id, store: r.store_id ? stores.get(r.store_id) ?? null : null, name: r.name, priceCents: r.price_cents, boughtAt: r.bought_at });
  }
  return prices;
}

/** Preisentwicklung der letzten Tage: je Artikel erster und letzter Preis, Veränderung in Prozent (nur bei mindestens zwei Käufen). */
export async function priceTrends(env: Env, userId: string, days = 90, limit = 12) {
  const rows = await env.DB.prepare('SELECT norm, name, price_cents, bought_at FROM prices WHERE user_id = ? AND bought_at >= ? ORDER BY norm, bought_at LIMIT 1500')
    .bind(userId, now() - days * 864e5).all<{ norm: string; name: string; price_cents: number; bought_at: number }>();
  const by = new Map<string, Array<{ name: string; p: number; t: number }>>();
  for (const r of rows.results) { const a = by.get(r.norm) ?? []; a.push({ name: r.name, p: r.price_cents, t: r.bought_at }); by.set(r.norm, a); }
  const out = [...by.values()].map((a) => {
    const first = a[0], last = a[a.length - 1];
    const changePct = a.length > 1 && first.p > 0 ? Math.round(((last.p - first.p) / first.p) * 1000) / 10 : null;
    return { name: last.name, lastCents: last.p, firstCents: first.p, changePct, n: a.length, lastAt: last.t };
  });
  out.sort((a, b) => (b.changePct !== null ? 1 : 0) - (a.changePct !== null ? 1 : 0) || Math.abs(b.changePct ?? 0) - Math.abs(a.changePct ?? 0) || b.n - a.n);
  return out.slice(0, limit);
}
