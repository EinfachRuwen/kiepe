import { describe, it, expect } from 'vitest';
import { availability, cmpAvailability, scoreRecipe, seasonCounts, type SuggestRecipe } from '../web/src/recipes/suggest';
import { makeIngredientImageMatcher } from '../shared/recipe/ingredient-image';
import { INGREDIENT_TERMS } from '../shared/recipe/ingredient-images.generated';
import { normalize } from '../shared/normalize';

const NOW = Date.parse('2026-12-03T12:00:00Z');
const rec = (id: string, ingredients: string[], o: Partial<SuggestRecipe> = {}): SuggestRecipe => ({ id, title: id, tags: [], ingredients, steps: ['Kochen'], prepMin: null, cookMin: null, totalMin: 40, rating: 0, favorite: false, lastCookedAt: null, ...o });
const match = makeIngredientImageMatcher(INGREDIENT_TERMS);
const pantry = ['Nudeln', 'Tomaten', 'Zwiebel', 'Parmesan'];
const has = (g: { name: string }) => pantry.some((p) => normalize(p) === normalize(g.name) || (!!match(p) && match(p) === match(g.name)));

describe('Was kann ich kochen?', () => {
  const alles = rec('alles', ['400 g Nudeln', '2 Tomaten', '1 Zwiebel', 'Salz', '2 EL Olivenöl']);
  const eine = rec('eine', ['400 g Nudeln', '2 Tomaten', '200 ml Sahne']);
  const drei = rec('drei', ['400 g Nudeln', '1 Zucchini', '1 Aubergine', '200 g Feta']);

  it('Grundzutaten zählen als vorhanden', () => {
    const av = availability(alles, has);
    expect(av).toMatchObject({ total: 3, have: 3, share: 1 });
    expect(av.missing).toEqual([]);
  });
  it('zählt Fehlendes mit Namen', () => {
    expect(availability(eine, has).missing).toEqual(['Sahne']);
    expect(availability(drei, has).missing).toEqual(['Zucchini', 'Aubergine', 'Feta']);
  });
  it('ordnet Zutaten über das Zutatenbild zu (Tomate = Tomaten)', () => {
    expect(availability(rec('t', ['1 Tomate']), has).missing).toEqual([]);
  });
  it('sortiert nach Anteil, dann weniger Fehlendes', () => {
    const list = [drei, eine, alles].map((r) => ({ r, av: availability(r, has) })).sort(cmpAvailability).map((x) => x.r.id);
    expect(list).toEqual(['alles', 'eine', 'drei']);
  });
  it('optionale Zutaten und Zwischenüberschriften fehlen nicht', () => {
    const av = availability(rec('o', ['# Soße', '1 Zwiebel', 'Petersilie nach Belieben']), has);
    expect(av.total).toBe(1);
  });
});

describe('Saison in den Vorschlägen', () => {
  const kuerbis = rec('k', ['1 Hokkaido-Kürbis', '1 Zwiebel']);
  const erdbeer = rec('e', ['500 g Erdbeeren', '1 Zwiebel']);
  const idOf = (n: string) => match(n);
  it('zählt Saisonzutaten', () => {
    expect(seasonCounts(kuerbis, idOf, 11).in).toBe(1);
    expect(seasonCounts(kuerbis, idOf, 11).ids).toEqual(['pumpkin-hokkaido']);
    expect(seasonCounts(erdbeer, idOf, 11)).toMatchObject({ in: 0, out: 1 });
  });
  it('Saisonrezept bekommt mehr Punkte als eins außerhalb der Saison', () => {
    const ctx = { day: '2026-12-04', now: NOW, planned: [] as SuggestRecipe[], month: 12, idOf };
    expect(scoreRecipe(kuerbis, ctx)).toBeGreaterThan(scoreRecipe(erdbeer, ctx));
    const without = { day: '2026-12-04', now: NOW, planned: [] as SuggestRecipe[] };
    expect(scoreRecipe(kuerbis, without)).toBe(scoreRecipe(erdbeer, without));
  });
});
