import { describe, it, expect } from 'vitest';
import { verifyAiRecipe, tokens, lineInSource } from '../shared/recipe/verify';

const SRC = `Linsen-Bolognese 🍝
Zutaten:
🥕 1 Karotte
🧅 1 Zwiebel
🫘 150 g rote Linsen
🍅 500 g passierte Tomaten
Zubereitung:
1️⃣ Gemüse würfeln und anbraten.
2️⃣ Linsen und Tomaten zugeben, 15 Minuten köcheln.`;
const READER = { ingredients: ['1 Karotte', '1 Zwiebel', '150 g rote Linsen', '500 g passierte Tomaten'], steps: ['Gemüse würfeln und anbraten.', 'Linsen und Tomaten zugeben, 15 Minuten köcheln.'] };

describe('KI-Prüfschritt', () => {
  it('Zahlen und Brüche werden vergleichbar', () => {
    expect(tokens('1½ EL Öl, 0,5 l Brühe')).toEqual(['1', '1/2', 'el', 'öl', '0.5', 'l', 'brühe']);
  });
  it('unverändertes Ergebnis besteht', () => {
    expect(verifyAiRecipe(READER, SRC, READER)).toEqual({ ok: true, problems: [] });
  });
  it('andere Beugung und Satzzeichen sind in Ordnung', () => {
    const ai = { ingredients: ['1 Karotte', '1 Zwiebel', '150 g rote Linsen', '500 g passierte Tomate'], steps: ['Gemüse würfeln und anbraten', 'Linsen und Tomaten zugeben, 15 Minuten köcheln'] };
    expect(verifyAiRecipe(ai, SRC, READER).ok).toBe(true);
  });
  it('geänderte Menge fällt auf', () => {
    const ai = { ...READER, ingredients: ['1 Karotte', '1 Zwiebel', '250 g rote Linsen', '500 g passierte Tomaten'] };
    const v = verifyAiRecipe(ai, SRC, READER);
    expect(v.ok).toBe(false);
    expect(v.problems.join('\n')).toContain('250 g rote Linsen');
  });
  it('erfundene Zutat fällt auf', () => {
    const ai = { ...READER, ingredients: [...READER.ingredients, '2 Zehen Knoblauch'] };
    expect(verifyAiRecipe(ai, SRC, READER).ok).toBe(false);
  });
  it('erfundener Schritt fällt auf', () => {
    const ai = { ...READER, steps: [...READER.steps, 'Mit frischem Basilikum und Parmesan servieren.'] };
    expect(verifyAiRecipe(ai, SRC, READER).ok).toBe(false);
  });
  it('weggelassene Zutat fällt auf', () => {
    const ai = { ...READER, ingredients: READER.ingredients.slice(0, 3) };
    const v = verifyAiRecipe(ai, SRC, READER);
    expect(v.ok).toBe(false);
    expect(v.problems.join('\n')).toContain('fehlt im KI-Ergebnis');
  });
  it('weggelassener Schritt fällt auf', () => {
    expect(verifyAiRecipe({ ...READER, steps: READER.steps.slice(0, 1) }, SRC, READER).ok).toBe(false);
  });
  it('Überschriften werden nicht geprüft', () => {
    expect(verifyAiRecipe({ ingredients: ['# Soße', ...READER.ingredients], steps: READER.steps }, SRC, READER).ok).toBe(true);
  });
  it('lineInSource nennt den Grund', () => {
    expect(lineInSource('99 g Zucker', tokens(SRC)).why).toBe('number');
    expect(lineInSource('Zucker und Mehl', tokens(SRC)).why).toBe('words');
  });
});
