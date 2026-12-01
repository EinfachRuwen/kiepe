import type { Env } from './env';
import { loadCatalog } from './catalog';
import { learnedSectionOrder, pairsForPurchase, TRIP_MS, type CategoryPair } from '../shared/storeorder';
import { now } from './util';

export interface StoreRow { id: string; name: string; section_order: string; learn?: number | null }

/**
 * Bereichs-Reihenfolge eines Geschäfts: eigene Reihenfolge (oder die der Liste) als Grundlage,
 * darauf die aus der Abhak-Reihenfolge gelernte, falls Lernen an ist.
 */
export async function storeOrder(env: Env, store: StoreRow, listOrder: string[] = []) {
  const manual = JSON.parse(store.section_order || '[]') as string[];
  const learn = store.learn !== 0;
  const { results } = learn
    ? await env.DB.prepare('SELECT before_cat AS before, after_cat AS after, n FROM store_category_pairs WHERE store_id = ?').bind(store.id).all<CategoryPair>()
    : { results: [] as CategoryPair[] };
  const observations = results.reduce((s, p) => s + p.n, 0);
  if (!learn || !observations) return { manual, order: manual, learn, observations };
  const { catalog } = await loadCatalog(env);
  const base = [...new Set([...(manual.length ? manual : listOrder), ...catalog.categories.map((c) => c.id), 'other'])];
  return { manual, order: learnedSectionOrder(base, results), learn, observations };
}

/**
 * Beim Abhaken in einem Geschäft: Paare "Bereich A vor Bereich B" für diesen Einkauf zählen.
 * Liefert die nötigen Anweisungen, damit sie im selben Batch wie der Kauf laufen.
 */
export async function learnStatements(env: Env, storeId: string, category: string | null, t = now()): Promise<D1PreparedStatement[]> {
  const { results } = await env.DB.prepare('SELECT category FROM purchases WHERE store_id = ? AND purchased_at > ? ORDER BY purchased_at').bind(storeId, t - TRIP_MS).all<{ category: string | null }>();
  return pairsForPurchase(results.map((r) => r.category), category).map((p) => env.DB.prepare(
    `INSERT INTO store_category_pairs (store_id, before_cat, after_cat, n, updated_at) VALUES (?, ?, ?, 1, ?)
     ON CONFLICT(store_id, before_cat, after_cat) DO UPDATE SET n = MIN(n + 1, 1000), updated_at = excluded.updated_at`,
  ).bind(storeId, p.before, p.after, t));
}
