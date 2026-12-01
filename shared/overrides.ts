import type { Catalog, CatalogCategory, CatalogItem } from './types';

export interface OverrideRow { id: string; de: string | null; en: string | null; category: string | null; icon: string | null; synonyms: string | null; hidden: number; custom: number; updated_at: number }
export interface CategoryOverrideRow { id: string; de: string; en: string; icon: string; position: number | null; custom: number; updated_at: number }

/** Wendet Admin-Änderungen (D1) auf den eingebauten Katalog an. Wird auch im Browser genauso gemacht. */
export function applyOverrides(base: Catalog, o: { items: OverrideRow[]; categories: CategoryOverrideRow[] }): Catalog {
  const items = new Map(base.items.map((i) => [i.id, { ...i }]));
  for (const r of o.items) {
    const ex = items.get(r.id);
    const merged: CatalogItem = {
      id: r.id,
      de: r.de ?? ex?.de ?? r.id,
      en: r.en ?? ex?.en ?? r.de ?? r.id,
      c: r.category ?? ex?.c ?? 'other',
      i: r.icon ?? ex?.i ?? 'basket',
      s: r.synonyms ? (JSON.parse(r.synonyms) as string[]) : ex?.s ?? [],
      custom: !!r.custom || undefined,
      hidden: !!r.hidden || undefined,
    };
    items.set(r.id, merged);
  }
  const cats = new Map<string, CatalogCategory & { position?: number }>(base.categories.map((c, i) => [c.id, { ...c, position: i * 10 }]));
  for (const r of o.categories) cats.set(r.id, { id: r.id, de: r.de, en: r.en, icon: r.icon, position: r.position ?? cats.get(r.id)?.position ?? 9999 });
  if (!cats.has('other')) cats.set('other', { id: 'other', de: 'Sonstiges', en: 'Other', icon: 'basket', position: 99999 });
  return {
    version: base.version,
    categories: [...cats.values()].sort((a, b) => (a.position ?? 0) - (b.position ?? 0)).map(({ position: _p, ...c }) => c),
    items: [...items.values()],
  };
}

