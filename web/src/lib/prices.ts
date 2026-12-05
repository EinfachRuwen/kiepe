// Bekannte Preise (aus Kassenbons und eingetragenen Preisen): einmal laden, auf Liste, im Einkaufsmodus und beim Artikel nutzen.
import { useEffect, useState } from 'preact/hooks';
import { get } from '../api';
import { normalize } from '../../../shared/normalize';

/** s: Laden, c: Cent, d: Datum, p: Produkt vom Bon (wenn es anders heißt als dein Wort). */
export interface KnownPrice { s: string | null; c: number; d: string; p?: string | null }
type Map_ = Record<string, KnownPrice[]>;

let cache: { at: number; map: Map_ } | null = null;
let loading: Promise<void> | null = null;
const subs = new Set<() => void>();
const FRESH = 5 * 60_000;

function load(force = false) {
  if (!force && (loading || (cache && Date.now() - cache.at < FRESH))) return;
  loading = get<{ prices: Map_ }>('/api/prices/known')
    .then((r) => { cache = { at: Date.now(), map: r.prices ?? {} }; subs.forEach((f) => f()); })
    .catch(() => undefined)
    .finally(() => { loading = null; });
}
/** Nach einem übernommenen Kassenbon neu laden. */
export const refreshKnownPrices = () => load(true);

export function useKnownPrices(): Map_ | null {
  const [, tick] = useState(0);
  useEffect(() => { const f = () => tick((n) => n + 1); subs.add(f); load(); return () => { subs.delete(f); }; }, []);
  return cache?.map ?? null;
}

/** Alle bekannten Preise eines Artikels (je Laden der letzte), günstigster zuerst. */
export function pricesOf(map: Map_ | null, item: { name: string; catalogId?: string | null }): KnownPrice[] {
  if (!map) return [];
  const key = normalize(item.name) || item.name.trim().toLowerCase();
  const a = map[`n:${key}`] ?? (item.catalogId ? map[`c:${item.catalogId}`] : undefined) ?? [];
  return [...a].sort((x, y) => x.c - y.c);
}

/** Preis für Summen: eigener Preis, sonst der zuletzt bezahlte (im Laden der Liste bevorzugt). */
export function priceFor(map: Map_ | null, item: { name: string; catalogId?: string | null; priceCents?: number | null }, store?: string | null): { cents: number; estimated: boolean; product?: string | null } | null {
  if (item.priceCents) return { cents: item.priceCents, estimated: false };
  const a = pricesOf(map, item);
  if (!a.length) return null;
  const inStore = store ? a.find((p) => p.s === store) : undefined;
  const latest = inStore ?? [...a].sort((x, y) => y.d.localeCompare(x.d))[0];
  const product = latest.p && normalize(latest.p) !== normalize(item.name) ? latest.p : null;
  return { cents: latest.c, estimated: true, product };
}

/** Summe einer Artikelliste mit Anteil geschätzter Preise. */
export function sumPrices(map: Map_ | null, items: Array<{ name: string; catalogId?: string | null; priceCents?: number | null }>, store?: string | null) {
  let cents = 0, known = 0, estimated = 0;
  for (const i of items) { const p = priceFor(map, i, store); if (!p) continue; cents += p.cents; known++; if (p.estimated) estimated++; }
  return { cents, known, estimated, count: items.length };
}
