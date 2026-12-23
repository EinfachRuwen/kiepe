// Gänge im Einkaufsmodus: Nummern, Umbenennen (pro Laden) und Verschieben (Reihenfolge des Ladens).
import { safeGet, safeSet } from './storage';
import { moveId } from './reorder';

/** Reihenfolge der Bereiche: die des Ladens (gelernt oder eigene), sonst die der Liste; nicht genannte folgen. */
export function orderFor(detail: { list: { sectionOrder: string[]; store: { sectionOrder: string[] } | null } }, categories: { id: string }[]): string[] {
  const own = detail.list.store?.sectionOrder?.length ? detail.list.store.sectionOrder : detail.list.sectionOrder;
  const rest = categories.map((c) => c.id).filter((c) => !own.includes(c));
  return [...new Set([...own, ...rest, 'other'])];
}

/** Gangnummern fortlaufend über die angezeigten Gänge (1, 2, 3 …). Lücken entstehen nur, wenn man leere Gänge mitzählt. */
export function numberAisles<T extends { id: string }>(groups: T[]): Array<T & { n: number }> {
  return groups.map((g, i) => ({ ...g, n: i + 1 }));
}

/**
 * Setzt einen Gang in der vollen Ladenreihenfolge eine Position nach oben/unten – relativ zu den
 * angezeigten Gängen (`visible`), damit ein Schritt immer sichtbar etwas verändert.
 * Gibt null zurück, wenn es nichts zu verschieben gibt.
 */
export function moveAisle(order: string[], visible: string[], id: string, dir: 'up' | 'down'): string[] | null {
  const at = visible.indexOf(id);
  const other = visible[at + (dir === 'up' ? -1 : 1)];
  if (at < 0 || other === undefined) return null;
  const full = order.includes(id) ? order : [...order, id];
  const target = full.indexOf(other);
  if (target < 0) return null;
  return moveId(full, id, target);
}

// Eigene Gangnamen: Der Laden kennt dafür kein Feld, deshalb pro Laden auf dem Gerät (offen, siehe docs/konzept/KONZEPT.md §6).
const nameKey = (scope: string) => `kiepe.aisleNames.${scope}`;
export function readAisleNames(scope: string, read: (k: string) => string | null = safeGet): Record<string, string> {
  try {
    const v = JSON.parse(read(nameKey(scope)) ?? '{}') as unknown;
    return v && typeof v === 'object' ? Object.fromEntries(Object.entries(v as Record<string, unknown>).filter(([, n]) => typeof n === 'string' && n)) as Record<string, string> : {};
  } catch { return {}; }
}
/** Leerer Name stellt den Standardnamen wieder her. */
export function writeAisleName(scope: string, id: string, name: string, io: { read?: (k: string) => string | null; write?: (k: string, v: string) => boolean } = {}): Record<string, string> {
  const cur = readAisleNames(scope, io.read);
  const n = name.trim().slice(0, 40);
  if (n) cur[id] = n; else delete cur[id];
  (io.write ?? safeSet)(nameKey(scope), JSON.stringify(cur));
  return cur;
}
