import { unwrapDb } from './d1guard';
/**
 * Kleiner Zwischenspeicher pro Isolate für teure Auswertungen (Nachkauf, Statistik). Je Datenbank getrennt, damit sich
 * Tests und mehrere Instanzen nicht in die Quere kommen. Fehlt der Treffer (anderer Isolate, Neustart), wird einfach neu gerechnet.
 */
const MAX_ENTRIES = 300;
const stores = new WeakMap<object, Map<string, { at: number; value: unknown }>>();

function storeOf(db: object) {
  let s = stores.get(db);
  if (!s) { s = new Map(); stores.set(db, s); }
  return s;
}

export async function memo<T>(env: { DB: unknown }, key: string, ttlMs: number, compute: () => Promise<T>): Promise<{ value: T; at: number }> {
  const s = storeOf(unwrapDb(env.DB));
  const hit = s.get(key);
  const t = Date.now();
  if (hit && t - hit.at < ttlMs) return { value: hit.value as T, at: hit.at };
  const value = await compute();
  if (s.size >= MAX_ENTRIES) s.delete(s.keys().next().value as string);
  s.set(key, { at: t, value });
  return { value, at: t };
}

export function dropMemo(env: { DB: unknown }, prefix: string): void {
  const s = storeOf(unwrapDb(env.DB));
  for (const k of s.keys()) if (k.startsWith(prefix)) s.delete(k);
}
