import { describe, it, expect } from 'vitest';
import { STORE_TEMPLATES, templateForName, templateOrder } from '../shared/storeTemplates';
import { builtinCatalog } from '../shared/catalog';

const ids = builtinCatalog.categories.map((c) => c.id);

describe('Ladenvorlagen', () => {
  it.each([
    ['Rewe Südstadt', 'supermarket'], ['REWE City', 'supermarket'], ['Edeka Müller', 'supermarket'], ['E-Center', 'supermarket'],
    ['Aldi Süd', 'discounter'], ['ALDI Nord Bahnhof', 'discounter'], ['Penny', 'discounter'], ['Netto Marken-Discount', 'discounter'],
    ['Lidl', 'lidl'], ['Kaufland Nord', 'hypermarket'], ['dm', 'drugstore'], ['Rossmann am Markt', 'drugstore'],
    ['Alnatura', 'organic'], ["denn's Biomarkt", 'organic'], ['Trinkgut', 'beverages'], ['Rewe Getränke', 'beverages'], ['Obi', 'diy'],
  ])('%s → %s', (name, id) => expect(templateForName(name)?.id).toBe(id));
  it('erkennt nichts Falsches', () => {
    expect(templateForName('Wochenmarkt')).toBeNull();
    expect(templateForName('Admiral Apotheke')).toBeNull();
    expect(templateForName('Hitzefrei Laden')).toBeNull();
  });
  it('jede Vorlage nennt nur echte Bereiche und ergibt eine vollständige Reihenfolge', () => {
    for (const t of STORE_TEMPLATES) {
      expect(t.order.filter((c) => !ids.includes(c))).toEqual([]);
      const o = templateOrder(t, ids);
      expect(o).toHaveLength(ids.length);
      expect(o.slice(0, 2)).toEqual(t.order.slice(0, 2));
    }
    expect(templateOrder(STORE_TEMPLATES.find((t) => t.id === 'lidl')!, ids)[0]).toBe('bread');
  });
});
