// Zusammenführen von Server-Daten mit dem lokalen (optimistischen) Stand einer Liste.
import { normalize } from '../../../shared/normalize';

export interface MergeItem { id: string; name: string; status: string; updatedAt: number; dueDate?: string | null }

/** Gleicher Schlüssel wie auf dem Server (worker/lists.ts → itemKey). */
export const itemKey = (name: string) => normalize(name) || name.trim().toLowerCase();
export const isTemp = (id: string) => id.startsWith('tmp-');

/**
 * Nimmt die Server-Antwort als Wahrheit und
 *  - entfernt doppelte Einträge (gleiche ID oder gleicher normalisierter Name; behalten wird der offene/neueste),
 *  - behält lokale, noch nicht bestätigte Artikel (tmp-…), solange sie unterwegs sind (pendingKeys) und
 *    der Server sie noch nicht kennt. Sobald der Server den Artikel liefert, verschwindet der tmp-Eintrag –
 *    so erscheint ein Artikel nie doppelt, egal in welcher Reihenfolge Antwort, WebSocket-Echo und Polling ankommen.
 */
export function mergeItems<T extends MergeItem>(server: T[], local: T[] | undefined, pendingKeys: Set<string>): T[] {
  const byKey = new Map<string, T>();
  const seenIds = new Set<string>();
  for (const it of server) {
    if (seenIds.has(it.id)) continue;
    seenIds.add(it.id);
    const k = itemKey(it.name);
    const prev = byKey.get(k);
    if (!prev) { byKey.set(k, it); continue; }
    const better = prev.status !== it.status ? (it.status === 'open' ? it : prev) : it.updatedAt > prev.updatedAt ? it : prev;
    byKey.set(k, better);
  }
  const out = [...byKey.values()];
  for (const it of local ?? []) {
    if (!isTemp(it.id)) continue;
    const k = itemKey(it.name);
    if (pendingKeys.has(k) && !byKey.has(k)) { out.push(it); byKey.set(k, it); }
  }
  // Server-Reihenfolge beibehalten (out ist bereits in Server-Reihenfolge, tmp-Einträge hinten)
  const order = new Map(server.map((it, i) => [it.id, i]));
  return out.sort((a, b) => (order.get(a.id) ?? 1e9) - (order.get(b.id) ?? 1e9));
}

/** Neue Liste mit den alten Objekten, wo sich nichts geändert hat; ist alles gleich, die alte Liste selbst. */
export function reuse<T extends { id: string }>(old: T[], next: T[]): T[] {
  const byId = new Map(old.map((x) => [x.id, x]));
  const out = next.map((x) => { const o = byId.get(x.id); return o && JSON.stringify(o) === JSON.stringify(x) ? o : x; });
  return out.length === old.length && out.every((x, i) => x === old[i]) ? old : out;
}

/** Prüft, ob ein Artikel gleichen Namens schon offen auf der Liste steht. */
export function findOpen<T extends MergeItem>(items: T[], name: string, today = new Date().toISOString().slice(0, 10)): T | undefined {
  const k = itemKey(name);
  return items.find((i) => i.status === 'open' && (!i.dueDate || i.dueDate <= today) && itemKey(i.name) === k);
}
