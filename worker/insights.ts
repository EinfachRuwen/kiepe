// Auswertungen aus der Kaufhistorie für App und MCP: Statistik, Verlauf, Nachkauf-Vorschläge.
import type { Env } from './env';
import { normalize } from '../shared/normalize';
import { analyze, type Purchase } from '../shared/repurchase';

async function listIdsOf(env: Env, uid: string): Promise<string[]> {
  return (await env.DB.prepare('SELECT list_id FROM list_members WHERE user_id = ?').bind(uid).all<{ list_id: string }>()).results.map((r) => r.list_id);
}

export async function purchaseHistory(env: Env, uid: string, days = 365, limit = 500) {
  const ids = await listIdsOf(env, uid);
  if (!ids.length) return [];
  const ph = ids.map(() => '?').join(',');
  const since = Date.now() - days * 864e5;
  const { results } = await env.DB.prepare(`SELECT name, catalog_id, category, spec, price_cents, purchased_at, store_id FROM purchases WHERE list_id IN (${ph}) AND purchased_at > ? ORDER BY purchased_at DESC LIMIT ?`).bind(...ids, since, Math.min(Math.max(limit, 1), 2000)).all<{ name: string; catalog_id: string | null; category: string | null; spec: string; price_cents: number | null; purchased_at: number; store_id: string | null }>();
  return results.map((r) => ({ name: r.name, spec: r.spec, category: r.category, priceCents: r.price_cents, store: r.store_id, boughtAt: new Date(r.purchased_at).toISOString() }));
}

export async function fullStats(env: Env, uid: string, days = 365) {
  const ids = await listIdsOf(env, uid);
  const empty = { periodDays: days, totalPurchases: 0, distinctItems: 0, totalSpendCents: 0, topItems: [], categories: [], months: [], weekdays: [], stores: [], budgets: [], avgBasket: null as null | { itemsPerTrip: number; trips: number } };
  if (!ids.length) return empty;
  const ph = ids.map(() => '?').join(',');
  const since = Date.now() - days * 864e5;
  const q = (sql: string, ...b: unknown[]) => env.DB.prepare(sql).bind(...b).all<any>();
  const [top, cats, months, wd, stores, budgets, totals, trips] = await Promise.all([
    q(`SELECT name, COUNT(*) AS n, MAX(purchased_at) AS last, MIN(purchased_at) AS first FROM purchases WHERE list_id IN (${ph}) AND purchased_at > ? GROUP BY COALESCE(catalog_id, lower(name)) ORDER BY n DESC LIMIT 25`, ...ids, since),
    q(`SELECT COALESCE(category, 'other') AS category, COUNT(*) AS n FROM purchases WHERE list_id IN (${ph}) AND purchased_at > ? GROUP BY category ORDER BY n DESC`, ...ids, since),
    q(`SELECT strftime('%Y-%m', purchased_at / 1000, 'unixepoch') AS month, COUNT(*) AS n, SUM(COALESCE(price_cents, 0)) AS cents FROM purchases WHERE list_id IN (${ph}) AND purchased_at > ? GROUP BY month ORDER BY month`, ...ids, since),
    q(`SELECT CAST(strftime('%w', purchased_at / 1000, 'unixepoch') AS INTEGER) AS wd, COUNT(*) AS n FROM purchases WHERE list_id IN (${ph}) AND purchased_at > ? GROUP BY wd ORDER BY wd`, ...ids, since),
    q(`SELECT s.name AS name, COUNT(*) AS n FROM purchases p JOIN stores s ON s.id = p.store_id WHERE p.list_id IN (${ph}) AND p.purchased_at > ? GROUP BY s.id ORDER BY n DESC`, ...ids, since),
    q(`SELECT l.name AS name, l.budget_cents AS budget, SUM(COALESCE(p.price_cents, 0)) AS spent FROM lists l LEFT JOIN purchases p ON p.list_id = l.id AND p.purchased_at > ? WHERE l.id IN (${ph}) GROUP BY l.id`, Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1), ...ids),
    q(`SELECT COUNT(*) AS n, COUNT(DISTINCT COALESCE(catalog_id, lower(name))) AS d, SUM(COALESCE(price_cents, 0)) AS cents FROM purchases WHERE list_id IN (${ph}) AND purchased_at > ?`, ...ids, since),
    q(`SELECT COUNT(*) AS trips FROM (SELECT 1 FROM purchases WHERE list_id IN (${ph}) AND purchased_at > ? GROUP BY list_id, strftime('%Y-%m-%d', purchased_at / 1000, 'unixepoch'))`, ...ids, since),
  ]);
  const t0 = totals.results[0] ?? { n: 0, d: 0, cents: 0 };
  const nTrips = trips.results[0]?.trips ?? 0;
  const DAYS = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
  return {
    periodDays: days, totalPurchases: t0.n, distinctItems: t0.d, totalSpendCents: t0.cents,
    topItems: top.results.map((r: any) => ({ name: r.name, times: r.n, lastBought: new Date(r.last).toISOString(), firstBought: new Date(r.first).toISOString() })),
    categories: cats.results, months: months.results,
    weekdays: wd.results.map((r: any) => ({ day: DAYS[r.wd], n: r.n })),
    stores: stores.results, budgets: budgets.results,
    avgBasket: nTrips ? { itemsPerTrip: Math.round((t0.n / nTrips) * 10) / 10, trips: nTrips } : null,
  };
}

export async function repurchase(env: Env, uid: string, opts: { limit?: number; minConfidence?: number; at?: number } = {}) {
  const ids = await listIdsOf(env, uid);
  if (!ids.length) return analyze([], Date.now());
  const ph = ids.map(() => '?').join(',');
  const { results } = await env.DB.prepare(`SELECT name, catalog_id, purchased_at FROM purchases WHERE list_id IN (${ph}) ORDER BY purchased_at`).bind(...ids).all<{ name: string; catalog_id: string | null; purchased_at: number }>();
  const ps: Purchase[] = results.map((r) => ({ key: r.catalog_id ?? 'own:' + normalize(r.name), name: r.name, at: r.purchased_at }));
  // Offene Artikel nicht erneut vorschlagen
  const open = new Set((await env.DB.prepare(`SELECT name, catalog_id FROM list_items WHERE list_id IN (${ph}) AND status = 'open'`).bind(...ids).all<{ name: string; catalog_id: string | null }>()).results.map((r) => r.catalog_id ?? 'own:' + normalize(r.name)));
  const r = analyze(ps, opts.at ?? Date.now(), { maxSuggestions: Math.min(opts.limit ?? 8, 30), ...(opts.minConfidence ? { minConfidence: opts.minConfidence } : {}) });
  return { ...r, suggestions: r.suggestions.filter((s) => !open.has(s.key)).map((s) => ({ ...s, lastAt: new Date(s.lastAt).toISOString(), expectedAt: new Date(s.expectedAt).toISOString() })) };
}
