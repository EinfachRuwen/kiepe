import { describe, it, expect } from 'vitest';
import { isCandidate, isWeekday, mainIngredient, scoreRecipe, suggestForDays, type SuggestRecipe } from '../web/src/recipes/suggest';

const NOW = Date.parse('2026-12-03T12:00:00Z');
const base = (o: Partial<SuggestRecipe>): SuggestRecipe => ({ id: 'a', title: 'Testgericht', tags: [], ingredients: ['200 g Linsen', '1 Zwiebel'], steps: ['Kochen'], prepMin: null, cookMin: null, totalMin: 45, rating: 0, favorite: false, lastCookedAt: null, ...o });
const ctx = (day = '2026-12-04') => ({ day, now: NOW, planned: [] as SuggestRecipe[] });

describe('Vorschläge für freie Tage', () => {
  it('Wochentage erkennen', () => {
    expect(isWeekday('2026-12-04')).toBe(true); // Freitag
    expect(isWeekday('2026-12-05')).toBe(false); // Samstag
  });
  it('Hauptzutat ist die erste Zutat ohne Grundzutaten', () => {
    expect(mainIngredient(base({ ingredients: ['# Teig', '1 EL Öl', 'Salz', '300 g Kürbis'] }))).toBe('kurbis');
  });
  it('Kuchen und Rezepte ohne Schritte sind keine Kandidaten', () => {
    expect(isCandidate(base({ title: 'Marmorkuchen' }))).toBe(false);
    expect(isCandidate(base({ steps: [] }))).toBe(false);
    expect(isCandidate(base({}))).toBe(true);
  });
  it('lange nicht gekocht schlägt kürzlich gekocht', () => {
    const old = scoreRecipe(base({ lastCookedAt: NOW - 90 * 864e5 }), ctx());
    const recent = scoreRecipe(base({ lastCookedAt: NOW - 2 * 864e5 }), ctx());
    expect(old).toBeGreaterThan(recent);
  });
  it('schnell zählt nur an Wochentagen', () => {
    const fast = base({ totalMin: 20 });
    expect(scoreRecipe(fast, ctx('2026-12-04')) - scoreRecipe(base({ totalMin: 45 }), ctx('2026-12-04'))).toBeCloseTo(2);
    expect(scoreRecipe(fast, ctx('2026-12-05'))).toBeLessThan(scoreRecipe(base({ totalMin: 45 }), ctx('2026-12-05')));
  });
  it('Bewertung und Vorrat heben die Punktzahl', () => {
    expect(scoreRecipe(base({ rating: 5 }), ctx())).toBeGreaterThan(scoreRecipe(base({ rating: 1 }), ctx()));
    const withPantry = scoreRecipe(base({}), { ...ctx(), has: () => true });
    expect(withPantry).toBeGreaterThan(scoreRecipe(base({}), ctx()));
  });
  it('gleiche Hauptzutat diese Woche wird abgewertet', () => {
    const lentils = base({ id: 'l1', ingredients: ['200 g Linsen'] });
    const again = base({ id: 'l2', ingredients: ['300 g Linsen', '1 Zwiebel'] });
    const other = base({ id: 'k1', ingredients: ['1 Kürbis'] });
    const c = { ...ctx(), planned: [lentils] };
    expect(scoreRecipe(again, c)).toBeLessThan(scoreRecipe(other, c));
  });
  it('vergibt je freiem Tag ein anderes Rezept, deterministisch, ohne bereits Geplantes', () => {
    const rs = [
      base({ id: 'a', title: 'Linsensuppe', ingredients: ['Linsen'], rating: 5 }),
      base({ id: 'b', title: 'Linsen-Bolognese', ingredients: ['Linsen'], rating: 4 }),
      base({ id: 'c', title: 'Kürbissuppe', ingredients: ['Kürbis'], rating: 3 }),
      base({ id: 'd', title: 'Geplant', ingredients: ['Reis'], rating: 5 }),
    ];
    const run = () => suggestForDays(['2026-12-04', '2026-12-05'], rs, { now: NOW, planned: [rs[3]] });
    const r = run();
    expect([...r.values()].map((x) => x.id)).toEqual(['a', 'c']); // b hat dieselbe Hauptzutat wie a
    expect([...run().values()].map((x) => x.id)).toEqual(['a', 'c']);
    expect([...r.values()].some((x) => x.id === 'd')).toBe(false);
  });
  it('liefert weniger Vorschläge, wenn nichts passt', () => {
    expect(suggestForDays(['2026-12-04'], [base({ steps: [] })], { now: NOW, planned: [] }).size).toBe(0);
  });
});

import { weekIngredientCount } from '../web/src/recipes/suggest';
describe('Zutaten der Woche', () => {
  it('zählt gleiche Zutaten einmal, ohne Grundzutaten und Vorrat', () => {
    const a = { ingredients: ['# Soße', '200 g Linsen', '1 Zwiebel', 'Salz', '2 EL Olivenöl'] };
    const b = { ingredients: ['300 g Linsen', '2 Karotten', '1 Zwiebel'] };
    expect(weekIngredientCount([a, b])).toBe(3);
    expect(weekIngredientCount([a, b], (g) => /zwiebel/i.test(g.name))).toBe(2);
    expect(weekIngredientCount([])).toBe(0);
  });
});
