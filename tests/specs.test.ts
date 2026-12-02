import { describe, expect, it } from 'vitest';
import catalog from '../shared/catalog.json';
import { applyQty, suggestSpecs, toggleOpt } from '../shared/specs';

describe('Mengen-Vorschläge', () => {
  it('gibt jedem Katalogartikel Mengen und Angaben', () => {
    for (const it of (catalog as any).items) {
      const s = suggestSpecs(it.de, it.c);
      expect(s.qty.length, it.de).toBeGreaterThanOrEqual(4);
      expect(s.opts.length, it.de).toBeGreaterThanOrEqual(5);
    }
  });
  it('Wasser bekommt still/Classic/Medium', () => {
    const o = suggestSpecs('Wasser', 'beverages').opts;
    expect(o).toEqual(expect.arrayContaining(['still', 'Classic', 'Medium']));
  });
  it('setzt Menge und Sorte zusammen', () => {
    expect(toggleOpt(applyQty('', '6 Flaschen'), 'still')).toBe('6 Flaschen · still');
    expect(applyQty('2 · still', '1 Kasten')).toBe('1 Kasten · still');
    expect(toggleOpt('6 Flaschen · still', 'still')).toBe('6 Flaschen');
  });
});
