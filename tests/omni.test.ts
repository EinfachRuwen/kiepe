import { describe, it, expect } from 'vitest';
import { classifyOmni, omniPath, searchTerm } from '../web/src/lib/omni';
import { haveSet, missingIngredients } from '../web/src/lib/missing';

describe('Eingabeleiste: „Was kann ich kochen?“', () => {
  it('Fragen ohne Zutat gehen zu „Was kann ich kochen?“', () => {
    for (const q of ['Was kann ich kochen?', 'Was koche ich heute?', 'was koche ich heute', 'Was kochen wir heute?', 'Was soll ich heute kochen?', 'Was gibt es heute zu essen?', 'What can I cook?']) {
      expect(classifyOmni(q), q).toEqual({ kind: 'cook', value: '' });
      expect(omniPath(classifyOmni(q)!)).toBe('/recipes?cook=1');
    }
  });
  it('mit Zutat bleibt es die Suche', () => {
    expect(classifyOmni('Was koche ich mit Linsen?')).toEqual({ kind: 'question', value: 'Linsen' });
    expect(classifyOmni('Wie koche ich Reis?')?.kind).toBe('question');
    expect(classifyOmni('Milch')?.kind).toBe('items');
  });
});

describe('Eingabeleiste: Erkennung', () => {
  it('Links gehen in den Rezeptimport', () => {
    expect(classifyOmni('https://www.instagram.com/reel/abc/')).toEqual({ kind: 'url', value: 'https://www.instagram.com/reel/abc/' });
    expect(classifyOmni('  www.chefkoch.de/rezepte/1 ')).toEqual({ kind: 'url', value: 'https://www.chefkoch.de/rezepte/1' });
    expect(classifyOmni('Schau mal https://tiktok.com/@a/video/1')?.kind).toBe('url');
    expect(omniPath(classifyOmni('https://a.de/x?y=1')!)).toBe('/recipes/import?url=https%3A%2F%2Fa.de%2Fx%3Fy%3D1');
  });
  it('Fragen gehen in die Suche', () => {
    expect(classifyOmni('Was koche ich mit Linsen?')).toEqual({ kind: 'question', value: 'Linsen' });
    expect(classifyOmni('Linsen?')).toEqual({ kind: 'question', value: 'Linsen' });
    expect(classifyOmni('wie wird Tiramisu')?.kind).toBe('question');
    expect(classifyOmni('Welche Suppen gibt es')?.kind).toBe('question');
    expect(classifyOmni('What can I cook with rice?')).toEqual({ kind: 'question', value: 'rice' });
    expect(omniPath(classifyOmni('Was koche ich mit Linsen?')!)).toBe('/recipes?q=Linsen');
  });
  it('alles andere sind Artikel', () => {
    expect(classifyOmni('2 kg Äpfel, Milch und Brot')).toEqual({ kind: 'items', value: '2 kg Äpfel, Milch und Brot' });
    expect(classifyOmni('Wasser')?.kind).toBe('items');
    expect(classifyOmni('Wasserkefir 2')?.kind).toBe('items');
    expect(classifyOmni('Milch')?.kind).toBe('items');
    expect(omniPath(classifyOmni('Milch')!)).toBeNull();
  });
  it('leer bleibt leer', () => {
    expect(classifyOmni('   ')).toBeNull();
    expect(searchTerm('Was?')).toBe('Was');
  });
});

describe('Es fehlt …', () => {
  const lines = ['# Sauce', '400 g Spaghetti', '1 Dose Tomaten', 'Salz', '2 EL Olivenöl', '1 Bund Basilikum', 'Basilikum', '1 Zwiebel, optional'];
  it('lässt Grundzutaten, Überschriften, Listenartikel und Vorrat weg', () => {
    const have = haveSet([{ name: 'Tomaten' }]);
    const m = missingIngredients(lines, have, { inPantry: (i) => /spaghetti/i.test(i.name) });
    expect(m.map((i) => i.name)).toEqual(['Basilikum']);
  });
  it('erkennt Zutaten über die Katalog-ID', () => {
    const have = haveSet([{ name: 'Passierte Tomaten', catalogId: 'tomate' }]);
    const m = missingIngredients(['1 Dose Tomaten'], have, { catalogId: () => 'tomate' });
    expect(m).toEqual([]);
  });
  it('alles fehlt ohne Liste', () => {
    expect(missingIngredients(lines, haveSet([])).map((i) => i.name)).toEqual(['Spaghetti', 'Tomaten', 'Basilikum']);
  });
});
