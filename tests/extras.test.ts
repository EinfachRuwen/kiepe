import { describe, it, expect } from 'vitest';
import { eanChecksum, ean13Bits, code128Bits } from '../web/src/lib/barcode';
import { parseRecipeHtml } from '../worker/recipes';
import { builtinCatalog } from '../shared/catalog';
import iconData from '../shared/icons.json';
import picData from '../shared/pics.json';

describe('Strichcodes', () => {
  it('berechnet EAN-13-Prüfziffern', () => {
    expect(eanChecksum('400638133393')).toBe(1);
    expect(ean13Bits('4006381333931')).toHaveLength(95);
    expect(ean13Bits('4006381333932')).toBeNull();
  });
  it('kodiert Code 128', () => {
    const bits = code128Bits('KIEPE-123')!;
    expect(bits.startsWith('11010010000')).toBe(true); // Start B
    expect(bits.endsWith('1100011101011')).toBe(true); // Stop
  });
});

describe('Rezept-Import', () => {
  it('liest schema.org/Recipe aus JSON-LD (auch in @graph)', () => {
    const html = `<html><head><script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"WebPage"},{"@type":["Recipe"],"name":"Kartoffelsuppe &amp; Speck","recipeYield":"4 Portionen","recipeIngredient":["1 kg Kartoffeln","2 Zwiebeln","200 g Speck"],"recipeInstructions":[{"@type":"HowToStep","text":"Schälen."},{"@type":"HowToStep","text":"Kochen."}],"image":{"url":"https://example.org/a.jpg"}}]}</script></head></html>`;
    const r = parseRecipeHtml(html, 'https://example.org/r');
    expect(r.title).toBe('Kartoffelsuppe & Speck');
    expect(r.servings).toBe(4);
    expect(r.ingredients).toHaveLength(3);
    expect(r.instructions).toBe('Schälen.\nKochen.');
    expect(r.imageUrl).toBe('https://example.org/a.jpg');
  });
  it('meldet fehlende Rezepte', () => {
    expect(() => parseRecipeHtml('<html></html>', 'https://example.org')).toThrow();
  });
});

describe('Katalog', () => {
  it('hat mindestens 1500 Artikel mit eindeutigen IDs und vorhandenen Icons', () => {
    expect(builtinCatalog.items.length).toBeGreaterThanOrEqual(1500);
    const ids = new Set(builtinCatalog.items.map((i) => i.id));
    expect(ids.size).toBe(builtinCatalog.items.length);
    const icons = new Set([...iconData.main, ...Object.keys(picData)]);
    const missing = builtinCatalog.items.filter((i) => !icons.has(i.i)).map((i) => i.id);
    const classic = Object.values(picData as Record<string, string>).filter((k) => !iconData.main.includes(k));
    expect(classic).toEqual([]);
    expect(missing).toEqual([]);
    const cats = new Set(builtinCatalog.categories.map((c) => c.id));
    expect(builtinCatalog.items.every((i) => cats.has(i.c))).toBe(true);
  });
});
