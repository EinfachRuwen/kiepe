import { describe, expect, it } from 'vitest';
import { composeMise, miseCompositionIndex, miseHue, pickMiseIds, MISE_COMPOSITIONS, MISE_MAX } from '../web/src/recipes/mise-core';
import { isOld, isQuick, isVegetarian } from '../web/src/recipes/filters';
import { makeIngredientImageMatcher } from '../shared/recipe/ingredient-image';
import { INGREDIENT_TERMS } from '../shared/recipe/ingredient-images.generated';

const match = makeIngredientImageMatcher(INGREDIENT_TERMS);
const ids = (lines: string[]) => pickMiseIds(lines, match);

describe('Mise en place', () => {
  it('lässt Grundzutaten weg und nimmt höchstens sieben Zutaten', () => {
    const out = ids(['500 g Spaghetti', '800 g Tomaten', '1 EL Salz', '2 EL Olivenöl', 'Wasser', '1 Bund Basilikum', '60 g Parmesan', '3 Knoblauchzehen', '2 Zwiebeln', '1 Karotte', '1 Gurke', '200 g Feta']);
    expect(out).not.toContain('salt');
    expect(out).not.toContain('water');
    expect(out).not.toContain('olive-oil');
    expect(out.length).toBeLessThanOrEqual(MISE_MAX);
    expect(out[0]).toBe('spaghetti');
  });
  it('sortiert nach Reihenfolge und Menge und führt jede Zutat nur einmal', () => {
    const out = ids(['1 Prise Chili', '800 g Tomaten', '2 Tomaten', '500 g Linsen']);
    expect(out.filter((x) => x === 'tomato')).toHaveLength(1);
    expect(out.indexOf('tomato')).toBeLessThan(out.length);
    expect(ids(['# Teig', '250 g Mehl'])).toEqual(['flour']);
  });
  it('wählt die Komposition deterministisch aus der Rezept-ID', () => {
    expect(miseCompositionIndex('abc')).toBe(miseCompositionIndex('abc'));
    const used = new Set(Array.from({ length: 60 }, (_, i) => miseCompositionIndex(`recipe-${i}`)));
    expect(used.size).toBe(MISE_COMPOSITIONS.length);
    const a = composeMise('r1', ['tomato', 'basil', 'garlic']);
    expect(composeMise('r1', ['tomato', 'basil', 'garlic'])).toEqual(a);
    expect(a.map((i) => i.id)).toEqual(['tomato', 'basil', 'garlic']);
  });
  it('hat sechs Kompositionen mit je sieben Plätzen innerhalb des Bildes', () => {
    expect(MISE_COMPOSITIONS).toHaveLength(6);
    for (const c of MISE_COMPOSITIONS) {
      expect(c).toHaveLength(MISE_MAX);
      for (const [x, y, size, rot] of c) { expect(x - size / 2).toBeGreaterThanOrEqual(0); expect(x + size / 2).toBeLessThanOrEqual(100); expect(y - size / 2).toBeGreaterThanOrEqual(0); expect(y + size / 2).toBeLessThanOrEqual(100); expect(Math.abs(rot)).toBeLessThanOrEqual(10); }
    }
  });
  it('tönt nach der Hauptzutat', () => {
    expect(miseHue(['tomato'])).not.toBe(miseHue(['basil']));
    expect(miseHue(['unknown-thing'])).toBe(82);
  });
});

describe('Schnellfilter der Bibliothek', () => {
  it('Schnell: unter 30 Minuten gesamt', () => {
    expect(isQuick({ prepMin: 10, cookMin: 15, totalMin: null })).toBe(true);
    expect(isQuick({ prepMin: 20, cookMin: 20, totalMin: null })).toBe(false);
    expect(isQuick({ prepMin: null, cookMin: null, totalMin: null })).toBe(false);
  });
  it('Lange her: über 60 Tage oder nie gekocht', () => {
    const now = Date.now();
    expect(isOld({ lastCookedAt: now - 61 * 864e5 }, now)).toBe(true);
    expect(isOld({ lastCookedAt: now - 10 * 864e5 }, now)).toBe(false);
    expect(isOld({ lastCookedAt: null }, now)).toBe(true);
  });
  it('Vegetarisch: keine Fleisch- und Fischzutaten laut Zutatenbildern', () => {
    expect(isVegetarian([], ['tomato', 'spaghetti', 'parmesan'])).toBe(true);
    expect(isVegetarian([], ['tomato', 'chicken-breast'])).toBe(false);
    expect(isVegetarian([], ['salmon-fillet'])).toBe(false);
    expect(isVegetarian([], ['plant-mince', 'king-oyster', 'chickpeas'])).toBe(true);
    expect(isVegetarian(['Vegetarisch'], ['bacon'])).toBe(true);
  });
});
