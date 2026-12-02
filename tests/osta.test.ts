import { describe, expect, it } from 'vitest';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { formatOstaNutrition, looksLikeOsta, parseOsta, parseOstaDuration, type OstaItem, type OstaPage } from '../shared/recipe/osta';
import { readLayout } from '../web/src/recipes/ostapdf';

// Synthetisches Rezept im Osta-Layout (A4, 595 pt breit): Kopf rechts oben, links Zutaten mit Aufzählungspunkten, rechts Schritte.
const it_ = (x: number, y: number, size: number, text: string): OstaItem => ({ x, y, size, text });
const bullet = (y: number) => ({ x: 88, y: y + 4 });

function page1(): OstaPage {
  const items: OstaItem[] = [
    it_(244.9, 739, 24.9, 'zitronen-olivenöl'), it_(244.9, 709, 24.9, 'kuchen mit thymian 🍋'),
    it_(244.9, 652, 12.5, 'Serves:'), it_(316, 652, 12.5, '6'), it_(355, 652, 12.5, 'Prep:'), it_(414, 652, 12.5, '15 min'), it_(444, 652, 12.5, 'Cook:'), it_(506, 652, 12.5, '1'), it_(506, 632, 12.5, 'h 5 min'),
    it_(259, 589, 12.2, 'Calories:'), it_(315, 589, 12.2, '412.5551 kcal'), it_(259, 569, 12.2, 'Fat:'), it_(285, 569, 12.2, '18.049 g'),
    it_(259, 549, 12.2, 'Carbs:'), it_(302, 549, 12.2, '51.2 g'), it_(259, 529, 12.2, 'Protein:'), it_(309, 529, 12.2, '7.3333 mg'),
    it_(84.6, 454, 14.9, 'Ingredients'),
    it_(98.6, 420, 12.5, '200 g mehl,'), it_(98.6, 400, 12.5, 'gesiebt (200g)'),
    it_(98.6, 380, 12.5, '½'), it_(111.7, 380, 12.5, 'cup olivenöl'),
    it_(98.6, 360, 12.5, '2 eier'), it_(98.6, 340, 12.5, 'saft & abrieb von 1 zitrone ('), it_(98.6, 320, 12.5, 'bio )'),
    it_(98.6, 300, 12.5, 'salz'),
    it_(275, 456, 13.7, '1'), it_(291.5, 457, 12.5, 'ofen auf 180°C'), it_(291.5, 437, 12.5, 'vorheizen.'),
    it_(273, 403, 13.7, '2'), it_(291.5, 404, 12.5, 'eier und zucker'), it_(291.5, 384, 12.5, 'schaumig schlagen.'),
    it_(273, 331, 13.7, '3'), it_(291.5, 332, 12.5, 'mehl unterheben ( nicht'), it_(291.5, 312, 12.5, 'übermixen ).'),
  ];
  return { width: 595, items, bullets: [bullet(420), bullet(380), bullet(360), bullet(340), bullet(300)] };
}
function page2(): OstaPage {
  return {
    width: 595,
    items: [
      it_(98.6, 770, 12.5, '1 prise pfeffer'), it_(98.6, 750, 12.5, 'zum servieren'),
      it_(273, 769, 13.7, '4'), it_(291.5, 770, 12.5, '40 minuten backen,'), it_(291.5, 750, 12.5, '375 grad nicht überschreiten.'),
      it_(273, 717, 13.7, '5'), it_(291.5, 718, 12.5, 'abkühlen lassen.'),
    ],
    bullets: [bullet(770)],
  };
}

describe('Osta-Parser', () => {
  it('liest Titel, Angaben, Zutaten und Schritte über den Seitenumbruch hinweg', () => {
    const r = parseOsta([page1(), page2()])!;
    expect(r.title).toBe('zitronen-olivenöl kuchen mit thymian 🍋');
    expect(r.servings).toBe(6);
    expect(r.prepMin).toBe(15);
    expect(r.cookMin).toBe(65);
    expect(r.sourceName).toBe('Osta');
    expect(r.sourceUid).toMatch(/^osta:/);
    expect(r.ingredients).toEqual(['200 g mehl, gesiebt (200g)', '½ cup olivenöl', '2 eier', 'saft & abrieb von 1 zitrone (bio)', 'salz', '1 prise pfeffer zum servieren']);
    expect(r.steps).toEqual(['ofen auf 180°C vorheizen.', 'eier und zucker schaumig schlagen.', 'mehl unterheben (nicht übermixen).', '40 minuten backen, 375 grad nicht überschreiten.', 'abkühlen lassen.']);
  });

  it('rundet Nährwerte und korrigiert das mg-Problem bei Eiweiß', () => {
    const r = parseOsta([page1(), page2()])!;
    expect(r.nutrition).toEqual({ calories: '413 kcal', fat: '18 g', carbs: '51,2 g', protein: '7,3 g' });
    expect(formatOstaNutrition('protein', '61.8982 mg')).toBe('61,9 g');
    expect(formatOstaNutrition('protein', '0.5 mg')).toBe('0,5 mg');
    expect(formatOstaNutrition('fat', '4.9059 g')).toBe('4,9 g');
    expect(formatOstaNutrition('calories', '283.4097 kcal')).toBe('283 kcal');
  });

  it('erkennt Osta-PDFs und lässt andere in Ruhe', () => {
    expect(looksLikeOsta([page1()])).toBe(true);
    expect(parseOsta([{ width: 595, bullets: [], items: [it_(50, 700, 20, 'Rechnung'), it_(50, 600, 12, 'Ingredients'), it_(50, 580, 12, 'Betrag 12 EUR')] }])).toBeNull();
    expect(parseOsta([])).toBeNull();
  });

  it('versteht deutsche Beschriftungen und Zeiten', () => {
    const p = page1();
    const de: Record<string, string> = { 'Serves:': 'Portionen:', 'Prep:': 'Vorbereitung:', 'Cook:': 'Kochzeit:', 'Calories:': 'Kalorien:', 'Fat:': 'Fett:', 'Carbs:': 'Kohlenhydrate:', 'Protein:': 'Eiweiß:', Ingredients: 'Zutaten' };
    p.items = p.items.map((i) => ({ ...i, text: de[i.text] ?? i.text }));
    const r = parseOsta([p, page2()])!;
    expect(r.servings).toBe(6);
    expect(r.cookMin).toBe(65);
    expect(r.nutrition.protein).toBe('7,3 g');
    expect(r.ingredients).toHaveLength(6);
  });

  it('kommt ohne Aufzählungspunkte zurecht (Notbehelf über Mengenangaben)', () => {
    const a = page1();
    a.bullets = [];
    const r = parseOsta([a, { ...page2(), bullets: [] }])!;
    expect(r.ingredients.slice(0, 2)).toEqual(['200 g mehl, gesiebt (200g)', '½ cup olivenöl']);
  });

  it('parst Zeiten', () => {
    expect(parseOstaDuration('-')).toBeNull();
    expect(parseOstaDuration('60 min')).toBe(60);
    expect(parseOstaDuration('1 h 30 min')).toBe(90);
    expect(parseOstaDuration('2 Std. 5 Min.')).toBe(125);
  });
});

describe('PDF-Layout (pdf.js)', () => {
  it('liest Text, Aufzählungspunkte und das größte Bild eines synthetischen PDFs', async () => {
    const pdf = await PDFDocument.create();
    const font = await pdf.embedFont(StandardFonts.Helvetica);
    const p = pdf.addPage([595, 842]);
    p.drawText('apfelkuchen', { x: 245, y: 739, size: 25, font });
    p.drawText('Serves: 8 Prep: 10 min Cook: 45 min', { x: 245, y: 652, size: 12, font });
    p.drawText('Ingredients', { x: 85, y: 454, size: 15, font });
    p.drawCircle({ x: 89, y: 424, size: 1.3 });
    p.drawText('3 aepfel,', { x: 99, y: 420, size: 12, font });
    p.drawText('geschaelt', { x: 99, y: 400, size: 12, font });
    p.drawCircle({ x: 89, y: 384, size: 1.3 });
    p.drawText('2 eier', { x: 99, y: 380, size: 12, font });
    p.drawText('1', { x: 274, y: 456, size: 14, font });
    p.drawText('aepfel schneiden.', { x: 291, y: 456, size: 12, font });
    p.drawText('2', { x: 274, y: 403, size: 14, font });
    p.drawText('backen.', { x: 291, y: 403, size: 12, font });
    const png = await pdf.embedPng(Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0)));
    p.drawImage(png, { x: 86, y: 626, width: 135, height: 135 });
    p.drawImage(png, { x: 319, y: 676, width: 25, height: 25 });
    const bytes = await pdf.save();

    const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const doc = await pdfjs.getDocument({ data: new Uint8Array(bytes), verbosity: 0 }).promise;
    const layout = await readLayout(doc, pdfjs.OPS);
    expect(layout.cover?.visible.map(Math.round)).toEqual([86, 626, 221, 761]);
    expect(layout.pages[0].bullets).toHaveLength(2);
    const r = parseOsta(layout.pages)!;
    expect(r.title).toBe('apfelkuchen');
    expect(r.servings).toBe(8);
    expect(r.cookMin).toBe(45);
    expect(r.ingredients).toEqual(['3 aepfel, geschaelt', '2 eier']);
    expect(r.steps).toEqual(['aepfel schneiden.', 'backen.']);
  }, 30000);
});
