import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFile } from 'node:fs/promises';
import { PDFDocument } from 'pdf-lib';
import { recipePdf, type PdfRecipe } from '../web/src/recipes/pdf';
import { emptyRecipe } from '../shared/recipe/model';

// Schriften kommen aus public/ (wie im Browser über fetch); Bilder fehlen in Node, die PDF muss auch ohne sie entstehen.
beforeEach(() => {
  vi.stubGlobal('fetch', async (url: string) => {
    try { const b = await readFile(new URL(`../public${url}`, import.meta.url)); return { ok: true, arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), blob: async () => null }; } catch { return { ok: false }; }
  });
});
afterEach(() => vi.unstubAllGlobals());

const base = (over: Partial<PdfRecipe> = {}): PdfRecipe => ({
  ...emptyRecipe(), title: 'Hähnchen-Curry', servings: 4, prepMin: 20, cookMin: 35, image: null, link: 'https://kiepe.example/r/abc', linkPublic: true,
  ingredients: ['# Curry', '600 g Hähnchenbrust', '2 Zwiebeln', 'Salz'], steps: ['# Vorbereiten', 'Zwiebeln würfeln. 5 Minuten dünsten.', 'Alles köcheln lassen.'],
  notes: 'Schmeckt am nächsten Tag noch besser.', nutrition: { ...emptyRecipe().nutrition, calories: '520', protein: '38 g' }, ...over,
});
const pages = async (blob: Blob) => (await PDFDocument.load(await blob.arrayBuffer())).getPageCount();
const bytes = async (blob: Blob) => new Uint8Array(await blob.arrayBuffer());

describe('Rezept-PDF', { timeout: 60_000 }, () => {
  it('erzeugt eine gültige PDF ohne Bilder', async () => {
    const blob = await recipePdf([base()], { lang: 'de' });
    expect(blob.type).toBe('application/pdf');
    expect(new TextDecoder().decode((await bytes(blob)).slice(0, 5))).toBe('%PDF-');
    expect(await pages(blob)).toBe(1);
  });
  it('bricht lange Rezepte sauber auf mehrere Seiten um', async () => {
    const long = base({ ingredients: Array.from({ length: 60 }, (_, i) => `${i + 1} g Zutat ${i + 1}`), steps: Array.from({ length: 40 }, (_, i) => `Schritt ${i + 1}: ${'Alles gut verrühren und ziehen lassen. '.repeat(6)}`) });
    expect(await pages(await recipePdf([long], { lang: 'de' }))).toBeGreaterThan(2);
  });
  it('unterstützt Letter und Englisch', async () => {
    const doc = await PDFDocument.load(await (await recipePdf([base()], { lang: 'en', paper: 'letter' })).arrayBuffer());
    expect(doc.getPage(0).getSize()).toEqual({ width: 612, height: 792 });
  });
  it('setzt mehrere Rezepte als Kochbuch mit Titelblatt und Inhalt', async () => {
    const blob = await recipePdf([base(), base({ title: 'Pfannkuchen' }), base({ title: 'Suppe' })], { lang: 'de', bookTitle: 'Familie' });
    expect(await pages(blob)).toBeGreaterThanOrEqual(5); // Titel + Inhalt + 3 Rezepte
  });
  it('kommt mit Sonderzeichen und leeren Feldern zurecht', async () => {
    expect(await pages(await recipePdf([base({ title: 'Crème brûlée 🍮 ½', ingredients: [], steps: [], notes: '', description: 'x'.repeat(900) })], { lang: 'de' }))).toBeGreaterThanOrEqual(1);
  });
});
