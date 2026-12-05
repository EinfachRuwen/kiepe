// Kassenbon: Bon-Kürzel verständlich machen, Positionen den Artikeln der Liste zuordnen, Preise speichern.
import type { Env } from './env';
import { loadCatalog } from './catalog';
import { normalize } from '../shared/normalize';
import type { Matcher } from '../shared/matcher';
import { now } from './util';
import { resolverFor } from './products';

export { receiptQuery } from '../shared/products';
import { receiptQuery } from '../shared/products';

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

type PriceRow = { name: string; norm?: string; catalog_id: string | null; product_id: string | null; store: string | null; price_cents: number; bought_at: number };

/** Preiszeilen der letzten Tage: aus Bons (prices) und von Hand an Artikeln eingetragene Preise (Kaufverlauf ohne Bon). */
async function priceRows(env: Env, userId: string, days: number): Promise<PriceRow[]> {
  const since = now() - days * DAY_MS;
  const [bon, manual] = await Promise.all([
    env.DB.prepare('SELECT p.name, p.norm, p.catalog_id, p.product_id, s.name AS store, p.price_cents, p.bought_at FROM prices p LEFT JOIN stores s ON s.id = p.store_id WHERE p.user_id = ? AND p.bought_at > ? AND p.price_cents > 0 ORDER BY p.bought_at DESC LIMIT 4000').bind(userId, since).all<PriceRow>(),
    env.DB.prepare('SELECT p.name, p.catalog_id, NULL AS product_id, s.name AS store, p.price_cents, p.purchased_at AS bought_at FROM purchases p LEFT JOIN stores s ON s.id = p.store_id WHERE p.list_id IN (SELECT list_id FROM list_members WHERE user_id = ?) AND p.receipt_id IS NULL AND p.price_cents > 0 AND p.purchased_at > ? ORDER BY p.purchased_at DESC LIMIT 2000').bind(userId, since).all<PriceRow>(),
  ]);
  return [...bon.results, ...manual.results].sort((a, b) => b.bought_at - a.bought_at);
}

/**
 * Bekannte Preise für die App, je Artikel (eigenes Wort, auch zusammengelegte Wörter) und Katalog-ID: der letzte Preis
 * pro Laden aus den letzten 180 Tagen, mit Produktname. So findet „Nutella“ auf der Liste den Preis der Eigenmarke.
 */
export async function knownPrices(env: Env, userId: string) {
  const rows = await priceRows(env, userId, 180);
  const { resolve, articles } = await resolverFor(env, userId, rows.map((r) => r.product_id));
  type P = { s: string | null; c: number; d: string; p?: string };
  const out: Record<string, P[]> = {};
  const add = (k: string, r: PriceRow, product: string | null) => {
    const a = (out[k] ??= []);
    if (a.length >= 5 || a.some((x) => x.s === (r.store ?? null))) return;
    a.push({ s: r.store ?? null, c: r.price_cents, d: new Date(r.bought_at).toISOString().slice(0, 10), ...(product ? { p: product } : {}) });
  };
  for (const r of rows) {
    const x = resolve(r);
    const product = x.productName && normalize(x.productName) !== normalize(x.name) ? x.productName : null;
    const norms = new Set([normalize(x.name)]);
    const art = x.articleId ? articles.byId.get(x.articleId) : undefined;
    if (art) { norms.add(art.norm); try { for (const a of JSON.parse(art.aliases || '[]')) norms.add(a); } catch { /* */ } }
    if (x.productName) norms.add(normalize(x.productName));
    for (const n of norms) if (n) add(`n:${n}`, r, product);
    if (x.catalogId) add(`c:${x.catalogId}`, r, product);
  }
  return out;
}

/** Wo ist es günstiger? Artikel mit Preisen aus mindestens zwei Läden, sortiert nach möglicher Ersparnis. */
export async function storeComparison(env: Env, userId: string, limit = 10) {
  const rows = await priceRows(env, userId, 180);
  const { resolve } = await resolverFor(env, userId, rows.map((r) => r.product_id));
  const by = new Map<string, { name: string; stores: Map<string, { store: string; cents: number; date: string; product: string | null }> }>();
  for (const r of rows) {
    if (!r.store) continue;
    const x = resolve(r);
    const e = by.get(x.key) ?? { name: x.name, stores: new Map() };
    if (!e.stores.has(r.store)) e.stores.set(r.store, { store: r.store, cents: r.price_cents, date: new Date(r.bought_at).toISOString().slice(0, 10), product: x.productName && x.productName !== x.name ? x.productName : null });
    by.set(x.key, e);
  }
  return [...by.values()]
    .filter((e) => e.stores.size >= 2)
    .map((e) => {
      const st = [...e.stores.values()].sort((a, b) => a.cents - b.cents);
      return { name: e.name, cheapest: st[0].store, cheapestCents: st[0].cents, highestCents: st[st.length - 1].cents, saveCents: st[st.length - 1].cents - st[0].cents, stores: st.map((x) => ({ store: x.store, cents: x.cents, date: x.date, product: x.product })) };
    })
    .filter((x) => x.saveCents > 0)
    .sort((x, y) => y.saveCents - x.saveCents)
    .slice(0, limit);
}

/** Letzte Preise je Laden für einen Artikel (Wort, Katalog-ID oder Produktname), mit Produkt. */
export async function latestPrices(env: Env, userId: string, q: { name?: string; catalogId?: string }) {
  const rows = await priceRows(env, userId, 3 * 365);
  const { resolve } = await resolverFor(env, userId, rows.map((r) => r.product_id));
  const want = q.name ? normalize(q.name) : '';
  const seen = new Set<string>();
  const prices = [];
  for (const r of rows) {
    const x = resolve(r);
    const hit = (want && (normalize(x.name) === want || normalize(x.productName ?? '') === want || normalize(r.name) === want)) || (q.catalogId && x.catalogId === q.catalogId);
    if (!hit) continue;
    const k = r.store ?? '';
    if (seen.has(k)) continue;
    seen.add(k);
    prices.push({ store: r.store, name: x.name, product: x.productName, priceCents: r.price_cents, boughtAt: r.bought_at });
    if (prices.length >= 20) break;
  }
  return prices;
}

/** Preisentwicklung je Produktname (nicht je Artikel: verschiedene Produkte sind keine Preisänderung). Mindestens zwei Käufe. */
export async function priceTrends(env: Env, userId: string, days = 90, limit = 12) {
  const rows = await env.DB.prepare('SELECT norm AS k, name, price_cents, bought_at FROM prices WHERE user_id = ? AND bought_at >= ? AND price_cents > 0 ORDER BY bought_at LIMIT 3000')
    .bind(userId, now() - days * 864e5).all<{ k: string; name: string; price_cents: number; bought_at: number }>();
  const by = new Map<string, Array<{ name: string; p: number; t: number }>>();
  for (const r of rows.results) { const a = by.get(r.k) ?? []; a.push({ name: r.name, p: r.price_cents, t: r.bought_at }); by.set(r.k, a); }
  const out = [...by.values()].map((a) => {
    const first = a[0], last = a[a.length - 1];
    const changePct = a.length > 1 && first.p > 0 ? Math.round(((last.p - first.p) / first.p) * 1000) / 10 : null;
    return { name: last.name, lastCents: last.p, firstCents: first.p, changePct, n: a.length, lastAt: last.t };
  });
  out.sort((a, b) => (b.changePct !== null ? 1 : 0) - (a.changePct !== null ? 1 : 0) || Math.abs(b.changePct ?? 0) - Math.abs(a.changePct ?? 0) || b.n - a.n);
  return out.slice(0, limit);
}
