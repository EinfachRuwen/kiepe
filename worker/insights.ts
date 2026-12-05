// Auswertungen aus der Kaufhistorie für App und MCP: Statistik, Verlauf, Nachkauf-Vorschläge.
import type { Env } from './env';
import { analyze, type Purchase } from '../shared/repurchase';
import { memo } from './memo';
import { resolverFor } from './products';
import { migrateProducts } from './products-backfill';

/** Auswertungen ändern sich nur langsam: so lange bleibt eine Berechnung pro Isolate im Speicher. */
export const INSIGHT_TTL = 10 * 60_000;
/** Nachkauf-Vorschläge schauen höchstens so weit zurück (die Kaufhistorie wächst unbegrenzt). */
const REPURCHASE_DAYS = 730;

async function listIdsOf(env: Env, uid: string): Promise<string[]> {
  return (await env.DB.prepare('SELECT list_id FROM list_members WHERE user_id = ?').bind(uid).all<{ list_id: string }>()).results.map((r) => r.list_id);
}

export async function purchaseHistory(env: Env, uid: string, days = 365, limit = 500) {
  const ids = await listIdsOf(env, uid);
  if (!ids.length) return [];
  const ph = ids.map(() => '?').join(',');
  const since = Date.now() - days * 864e5;
  const { results } = await env.DB.prepare(`SELECT p.name, p.catalog_id, p.category, p.spec, p.price_cents, p.purchased_at, s.name AS store, p.product_id FROM purchases p LEFT JOIN stores s ON s.id = p.store_id WHERE p.list_id IN (${ph}) AND p.purchased_at > ? ORDER BY p.purchased_at DESC LIMIT ?`).bind(...ids, since, Math.min(Math.max(limit, 1), 2000)).all<{ name: string; catalog_id: string | null; category: string | null; spec: string; price_cents: number | null; purchased_at: number; store: string | null; product_id: string | null }>();
  const { resolve } = await resolverFor(env, uid, results.map((r) => r.product_id));
  return results.map((r) => { const x = resolve(r); return { name: x.name, product: x.productName && x.productName !== x.name ? x.productName : null, spec: r.spec, category: r.category, priceCents: r.price_cents, store: r.store, boughtAt: new Date(r.purchased_at).toISOString() }; });
}

export async function fullStats(env: Env, uid: string, days = 365) {
  const ids = await listIdsOf(env, uid);
  await migrateProducts(env);
  return (await memo(env, `stats:${uid}:${ids.join(',')}:${days}`, INSIGHT_TTL, () => computeFullStats(env, uid, ids, days))).value;
}

async function computeFullStats(env: Env, uid: string, ids: string[], days: number) {
  const empty = { periodDays: days, totalPurchases: 0, distinctItems: 0, totalSpendCents: 0, topItems: [], categories: [], months: [], weekdays: [], stores: [], budgets: [], avgBasket: null as null | { itemsPerTrip: number; trips: number } };
  if (!ids.length) return empty;
  const ph = ids.map(() => '?').join(',');
  const since = Date.now() - days * 864e5;
  const q = (sql: string, ...b: unknown[]) => env.DB.prepare(sql).bind(...b).all<any>();
  const [rows, cats, months, wd, stores, budgets, totals, trips] = await Promise.all([
    q(`SELECT name, catalog_id, product_id, purchased_at FROM purchases WHERE list_id IN (${ph}) AND purchased_at > ? ORDER BY purchased_at LIMIT 20000`, ...ids, since),
    q(`SELECT COALESCE(category, 'other') AS category, COUNT(*) AS n FROM purchases WHERE list_id IN (${ph}) AND purchased_at > ? GROUP BY category ORDER BY n DESC`, ...ids, since),
    q(`SELECT strftime('%Y-%m', purchased_at / 1000, 'unixepoch') AS month, COUNT(*) AS n, SUM(COALESCE(price_cents, 0)) AS cents FROM purchases WHERE list_id IN (${ph}) AND purchased_at > ? GROUP BY month ORDER BY month`, ...ids, since),
    q(`SELECT CAST(strftime('%w', purchased_at / 1000, 'unixepoch') AS INTEGER) AS wd, COUNT(*) AS n FROM purchases WHERE list_id IN (${ph}) AND purchased_at > ? GROUP BY wd ORDER BY wd`, ...ids, since),
    q(`SELECT s.name AS name, COUNT(*) AS n FROM purchases p JOIN stores s ON s.id = p.store_id WHERE p.list_id IN (${ph}) AND p.purchased_at > ? GROUP BY s.id ORDER BY n DESC`, ...ids, since),
    q(`SELECT l.name AS name, l.budget_cents AS budget, SUM(COALESCE(p.price_cents, 0)) AS spent FROM lists l LEFT JOIN purchases p ON p.list_id = l.id AND p.purchased_at > ? WHERE l.id IN (${ph}) GROUP BY l.id`, Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1), ...ids),
    q(`SELECT COUNT(*) AS n, COUNT(DISTINCT COALESCE(catalog_id, lower(name))) AS d, SUM(COALESCE(price_cents, 0)) AS cents FROM purchases WHERE list_id IN (${ph}) AND purchased_at > ?`, ...ids, since),
    q(`SELECT COUNT(*) AS trips FROM (SELECT 1 FROM purchases WHERE list_id IN (${ph}) AND purchased_at > ? GROUP BY list_id, strftime('%Y-%m-%d', purchased_at / 1000, 'unixepoch'))`, ...ids, since),
  ]);
  const t0 = totals.results[0] ?? { n: 0, d: 0, cents: 0 };
  const { top: topRows, distinct } = await articleTop(env, uid, rows.results, 25);
  const top = { results: topRows };
  t0.d = distinct;
  const nTrips = trips.results[0]?.trips ?? 0;
  const DAYS = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
  return {
    periodDays: days, totalPurchases: t0.n, distinctItems: t0.d, totalSpendCents: t0.cents,
    topItems: top.results.map((r) => ({ name: r.name, times: r.n, lastBought: new Date(r.last).toISOString(), firstBought: new Date(r.first).toISOString() })),
    categories: cats.results, months: months.results,
    weekdays: wd.results.map((r: any) => ({ day: DAYS[r.wd], n: r.n })),
    stores: stores.results, budgets: budgets.results,
    avgBasket: nTrips ? { itemsPerTrip: Math.round((t0.n / nTrips) * 10) / 10, trips: nTrips } : null,
  };
}

type Row = { name: string; catalog_id: string | null; product_id: string | null; purchased_at: number; price_cents?: number | null };

/** Häufigste Artikel (eigene Wörter, Schreibvarianten und Produkte zusammengefasst) und Zahl verschiedener Artikel. */
export async function articleTop(env: Env, uid: string, rows: Row[], limit: number) {
  const { resolve } = await resolverFor(env, uid, rows.map((r) => r.product_id));
  const by = new Map<string, { key: string; name: string; n: number; cents: number; first: number; last: number }>();
  for (const r of rows) {
    const x = resolve(r);
    const e = by.get(x.key) ?? { key: x.key, name: x.name, n: 0, cents: 0, first: r.purchased_at, last: r.purchased_at };
    e.n++; e.cents += r.price_cents ?? 0; e.first = Math.min(e.first, r.purchased_at); e.last = Math.max(e.last, r.purchased_at);
    by.set(x.key, e);
  }
  return { top: [...by.values()].sort((a, b) => b.n - a.n || b.cents - a.cents).slice(0, limit), distinct: by.size };
}

export async function repurchase(env: Env, uid: string, opts: { limit?: number; minConfidence?: number; at?: number } = {}) {
  const ids = await listIdsOf(env, uid);
  if (!ids.length) return analyze([], Date.now());
  const ph = ids.map(() => '?').join(',');
  const at = opts.at ?? Date.now();
  const analysisOpts = { maxSuggestions: Math.min(opts.limit ?? 8, 30), ...(opts.minConfidence ? { minConfidence: opts.minConfidence } : {}) };
  await migrateProducts(env);
  const compute = async () => {
    const { results } = await env.DB.prepare(`SELECT name, catalog_id, product_id, purchased_at FROM purchases WHERE list_id IN (${ph}) AND purchased_at > ? ORDER BY purchased_at`).bind(...ids, at - REPURCHASE_DAYS * 864e5).all<Row>();
    const { resolve } = await resolverFor(env, uid, results.map((r) => r.product_id));
    // Schlüssel ist das eigene Wort: Saskia Medium und Saskia Still zählen beide bei „Wasser“, Listenkäufe auch
    const meta = new Map<string, { catalogId: string | null; product: string | null }>();
    const ps: Purchase[] = results.map((r) => {
      const x = resolve(r);
      meta.set(x.key, { catalogId: x.catalogId, product: x.productName && x.productName !== x.name ? x.productName : meta.get(x.key)?.product ?? null });
      return { key: x.key, name: x.name, at: r.purchased_at };
    });
    const res = analyze(ps, at, analysisOpts);
    return { ...res, suggestions: res.suggestions.map((s) => ({ ...s, catalogId: meta.get(s.key)?.catalogId ?? null, product: meta.get(s.key)?.product ?? null })) };
  };
  // Die Analyse liest die ganze Kaufhistorie: je Person nur alle paar Minuten neu rechnen (nicht bei jedem Abhaken).
  // Tests und feste Zeitpunkte (opts.at) rechnen immer frisch.
  const cached = opts.at ? { value: await compute(), at: Date.now() } : await memo(env, `repurchase:${uid}:${ids.join(',')}:${analysisOpts.maxSuggestions}:${opts.minConfidence ?? ''}`, INSIGHT_TTL, compute);
  const r = cached.value;
  // Offene Artikel nicht erneut vorschlagen, ebenso alles, was seit der Berechnung angefasst (z. B. gerade gekauft) wurde:
  // beides läuft immer frisch, ist aber klein (Index auf Status bzw. Änderungszeit).
  const [open, touched] = await Promise.all([
    env.DB.prepare(`SELECT name, catalog_id FROM list_items WHERE list_id IN (${ph}) AND status = 'open'`).bind(...ids).all<{ name: string; catalog_id: string | null }>(),
    env.DB.prepare(`SELECT name, catalog_id FROM list_items WHERE list_id IN (${ph}) AND updated_at > ?`).bind(...ids, cached.at).all<{ name: string; catalog_id: string | null }>(),
  ]);
  const { resolve } = await resolverFor(env, uid, []);
  const skip = new Set([...open.results, ...touched.results].map((x) => resolve(x).key));
  return { ...r, suggestions: r.suggestions.filter((s) => !skip.has(s.key)).map((s) => ({ ...s, lastAt: new Date(s.lastAt).toISOString(), expectedAt: new Date(s.expectedAt).toISOString() })) };
}
