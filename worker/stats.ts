// Statistik-Seite: alles in einem Aufruf, je Person und Zeitraum 10 Minuten zwischengespeichert (D1 schonen).
// Grundlage ist der Kaufverlauf (purchases): Abgehaktes und, seit es Einkäufe gibt, jede Zeile eines Kassenbons.
import type { Env } from './env';
import { memo } from './memo';
import { INSIGHT_TTL, articleTop, repurchase } from './insights';
import { migrateProducts } from './products-backfill';
import { countUnassigned } from './products';
import { priceTrends, storeComparison } from './receipt';
import { listReceipts } from './bons';

const DAY = 864e5;
const monthStart = (d: Date, back = 0) => Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - back, 1);

export async function statsOverview(env: Env, uid: string, days: number) {
  await migrateProducts(env);
  return (await memo(env, `stats-v2:${uid}:${days}`, INSIGHT_TTL, () => compute(env, uid, days))).value;
}

async function compute(env: Env, uid: string, days: number) {
  const ids = (await env.DB.prepare('SELECT list_id FROM list_members WHERE user_id = ?').bind(uid).all<{ list_id: string }>()).results.map((r) => r.list_id);
  const nowD = new Date();
  const since = Date.now() - days * DAY;
  const empty = { days, total: 0, kpi: null, months: [], top: [], categories: [], stores: [], weekdays: [], budgets: [], trends: [], cheaper: [], receipts: [], soon: [], extras: null as Extras | null, unassigned: 0 };
  if (!ids.length) return empty;
  const ph = ids.map(() => '?').join(',');
  const q = <T = any>(sql: string, ...b: unknown[]) => env.DB.prepare(sql).bind(...b).all<T>().then((r) => r.results);
  const P = `FROM purchases p WHERE p.list_id IN (${ph})`;
  const trip = `COALESCE(p.receipt_id, p.list_id || '|' || strftime('%Y-%m-%d', p.purchased_at / 1000, 'unixepoch'))`;
  const [totals, months, topRows, cats, stores, wd, budgets, trends, cheaper, receipts, soon, extras, unassigned] = await Promise.all([
    q(`SELECT COUNT(*) AS n, COUNT(DISTINCT COALESCE(p.catalog_id, lower(p.name))) AS distinct_items, SUM(COALESCE(p.price_cents, 0)) AS cents, SUM(p.price_cents IS NOT NULL) AS priced,
        COUNT(DISTINCT ${trip}) AS trips, COUNT(DISTINCT CASE WHEN p.price_cents IS NOT NULL THEN ${trip} END) AS priced_trips,
        SUM(CASE WHEN p.purchased_at >= ? THEN COALESCE(p.price_cents, 0) ELSE 0 END) AS month_cents,
        SUM(CASE WHEN p.purchased_at >= ? AND p.purchased_at < ? THEN COALESCE(p.price_cents, 0) ELSE 0 END) AS prev_cents,
        (SELECT COUNT(*) ${P}) AS all_time
      ${P} AND p.purchased_at > ?`, monthStart(nowD), monthStart(nowD, 1), Math.min(monthStart(nowD), monthStart(nowD, 1) + (Date.now() - monthStart(nowD))), ...ids, ...ids, Math.min(since, monthStart(nowD, 1))),
    q(`SELECT strftime('%Y-%m', p.purchased_at / 1000, 'unixepoch') AS month, COUNT(*) AS n, SUM(COALESCE(p.price_cents, 0)) AS cents, COUNT(DISTINCT ${trip}) AS trips ${P} AND p.purchased_at >= ? GROUP BY month ORDER BY month`, ...ids, monthStart(nowD, 11)),
    q(`SELECT p.name, p.catalog_id, p.product_id, p.price_cents, p.purchased_at ${P} AND p.purchased_at > ? ORDER BY p.purchased_at LIMIT 20000`, ...ids, since),
    q(`SELECT COALESCE(p.category, 'other') AS category, COUNT(*) AS n, SUM(COALESCE(p.price_cents, 0)) AS cents ${P} AND p.purchased_at > ? GROUP BY 1 ORDER BY cents DESC, n DESC`, ...ids, since),
    q(`SELECT s.name AS name, COUNT(DISTINCT ${trip}) AS trips, SUM(COALESCE(p.price_cents, 0)) AS cents FROM purchases p JOIN stores s ON s.id = p.store_id WHERE p.list_id IN (${ph}) AND p.purchased_at > ? GROUP BY s.id ORDER BY cents DESC, trips DESC`, ...ids, since),
    q(`SELECT CAST(strftime('%w', p.purchased_at / 1000, 'unixepoch') AS INTEGER) AS wd, COUNT(DISTINCT ${trip}) AS trips ${P} AND p.purchased_at > ? GROUP BY wd`, ...ids, since),
    q(`SELECT l.id, l.name, l.budget_cents AS budget, SUM(COALESCE(p.price_cents, 0)) AS cents FROM lists l LEFT JOIN purchases p ON p.list_id = l.id AND p.purchased_at >= ? WHERE l.id IN (${ph}) AND l.budget_cents > 0 GROUP BY l.id`, monthStart(nowD), ...ids),
    priceTrends(env, uid, Math.max(days, 60), 8),
    storeComparison(env, uid, 8),
    listReceipts(env, uid, 8),
    repurchase(env, uid, { limit: 6 }).then((r: any) => r.suggestions ?? []).catch(() => []),
    bonExtrasFor(env, uid, ids, since),
    countUnassigned(env, uid).catch(() => 0),
  ]);
  const { top, distinct } = await articleTop(env, uid, topRows as any[], 12);
  const t = (totals[0] ?? {}) as any;
  if (!t.all_time) return { ...empty, receipts, extras, unassigned };
  const inPeriod = await q(`SELECT COUNT(*) AS n, SUM(COALESCE(p.price_cents, 0)) AS cents, SUM(p.price_cents IS NOT NULL) AS priced, COUNT(DISTINCT ${trip}) AS trips, COUNT(DISTINCT CASE WHEN p.price_cents IS NOT NULL THEN ${trip} END) AS priced_trips, COUNT(DISTINCT COALESCE(p.catalog_id, lower(p.name))) AS distinct_items ${P} AND p.purchased_at > ?`, ...ids, since);
  const k = (inPeriod[0] ?? {}) as any;
  const wdMap = new Map((wd as any[]).map((r) => [r.wd, r.trips]));
  return {
    days, total: t.all_time,
    kpi: {
      spendCents: k.cents ?? 0, monthCents: t.month_cents ?? 0, prevMonthCents: t.prev_cents ?? 0,
      trips: k.trips ?? 0, avgTripCents: k.priced_trips ? Math.round((k.cents ?? 0) / k.priced_trips) : null,
      items: k.n ?? 0, distinctItems: distinct, pricedShare: k.n ? Math.round(((k.priced ?? 0) / k.n) * 100) / 100 : 0,
    },
    months: fillMonths(nowD, months as any[]),
    top: top.map((r) => ({ name: r.name, n: r.n, cents: r.cents, last: new Date(r.last).toISOString().slice(0, 10) })),
    categories: cats, stores,
    weekdays: [1, 2, 3, 4, 5, 6, 0].map((d) => ({ wd: d, trips: wdMap.get(d) ?? 0 })),
    budgets, trends, cheaper, receipts,
    soon: (soon as any[]).map((s) => ({ name: s.name, expectedAt: String(s.expectedAt).slice(0, 10), reason: s.reason ?? null })),
    extras, unassigned,
  };
}

interface Extras { savedCents: number; depositOpenCents: number; depositPaidCents: number; depositBackCents: number }
/** Gespart (Rabatte im Zeitraum) und Pfandkonto (bezahltes minus zurückgegebenes Pfand, seit Beginn). */
async function bonExtrasFor(env: Env, uid: string, ids: string[], since: number): Promise<Extras> {
  const ph = ids.map(() => '?').join(',');
  const { results } = await env.DB.prepare(`SELECT rl.kind, SUM(CASE WHEN r.bought_at > ? THEN rl.price_cents ELSE 0 END) AS period, SUM(rl.price_cents) AS total
    FROM receipt_lines rl JOIN receipts r ON r.id = rl.receipt_id
    WHERE (r.user_id = ? OR r.list_id IN (${ph})) AND r.kind = 'groceries' AND rl.kind IN ('discount', 'deposit', 'deposit_return') GROUP BY rl.kind`)
    .bind(since, uid, ...ids).all<{ kind: string; period: number; total: number }>();
  const by = new Map(results.map((r) => [r.kind, r]));
  const paid = Math.max(0, by.get('deposit')?.total ?? 0), back = Math.abs(by.get('deposit_return')?.total ?? 0);
  return { savedCents: Math.abs(by.get('discount')?.period ?? 0), depositPaidCents: paid, depositBackCents: back, depositOpenCents: Math.max(0, paid - back) };
}

function fillMonths(d: Date, rows: Array<{ month: string; n: number; cents: number; trips: number }>) {
  const by = new Map(rows.map((r) => [r.month, r]));
  return Array.from({ length: 12 }, (_, i) => {
    const m = new Date(monthStart(d, 11 - i)).toISOString().slice(0, 7);
    const r = by.get(m);
    return { month: m, n: r?.n ?? 0, cents: r?.cents ?? 0, trips: r?.trips ?? 0 };
  });
}
