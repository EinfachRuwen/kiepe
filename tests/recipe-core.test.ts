import { describe, expect, it } from 'vitest';
import { convertMeasure, formatMeasure, formatNumber, parseAmount } from '../shared/recipe/units';
import { formatIngredient, ingredientLine, isStaple, parseIngredient } from '../shared/recipe/ingredient';
import { annotateStep, findTimers, formatClock, formatMinutes, parseDuration, stepIngredientIndexes, structureSteps } from '../shared/recipe/steps';
import { parseRecipeText, parseNutritionText } from '../shared/recipe/textimport';
import { fromCrumb, fromMela, fromPaprika, recipesFromJson } from '../shared/recipe/formats';
import { parseRecipePage, isBlockedPage } from '../shared/recipe/html';
import { recipeToMarkdown, recipeToText } from '../shared/recipe/export';
import { sanitizeRecipe } from '../shared/recipe/model';

describe('Mengen und Einheiten', () => {
  it('liest Zahlen, Brüche und Zahlwörter', () => {
    expect(parseAmount('1,5')).toBe(1.5);
    expect(parseAmount('1 1/2')).toBe(1.5);
    expect(parseAmount('1½')).toBe(1.5);
    expect(parseAmount('¾')).toBe(0.75);
    expect(parseAmount('1.000')).toBe(1000);
    expect(parseAmount('zwei')).toBe(2);
  });
  it('formatiert hübsch', () => {
    expect(formatNumber(0.5, { fraction: true })).toBe('½');
    expect(formatNumber(1.33, { fraction: true })).toBe('1⅓');
    expect(formatNumber(62.5)).toBe('65');
    expect(formatNumber(2.25)).toBe('2,25');
    expect(formatNumber(2.26, { lang: 'en' })).toBe('2.3');
  });
  it('wechselt die Größenordnung und rechnet um', () => {
    expect(formatMeasure(convertMeasure({ amount: 1500, unit: 'g' }, 'original'))).toBe('1,5 kg');
    expect(formatMeasure(convertMeasure({ amount: 0.25, unit: 'l' }, 'original'))).toBe('250 ml');
    expect(formatMeasure(convertMeasure({ amount: 1, unit: 'cup' }, 'metric'))).toBe('240 ml');
    expect(formatMeasure(convertMeasure({ amount: 8, unit: 'oz' }, 'metric'))).toBe('225 g');
    expect(formatMeasure(convertMeasure({ amount: 240, unit: 'ml' }, 'us'), 'en')).toBe('1 cup');
    expect(formatMeasure(convertMeasure({ amount: 2, unit: 'tbsp' }, 'us'), 'en')).toBe('2 tbsp');
    expect(formatMeasure(convertMeasure({ amount: 500, unit: 'g' }, 'us'), 'en')).toBe('1⅛ lb');
  });
});

describe('Zutatenzeilen', () => {
  const p = (s: string) => parseIngredient(s);
  it('zerlegt Menge, Einheit, Name und Zusatz', () => {
    expect(p('200 g Mehl (Type 405)')).toMatchObject({ amount: 200, unit: 'g', name: 'Mehl', note: 'Type 405' });
    expect(p('1 Dose (400 g) gehackte Tomaten')).toMatchObject({ amount: 1, unit: 'can', name: 'gehackte Tomaten', note: '400 g' });
    expect(p('2–3 Zehen Knoblauch, fein gehackt')).toMatchObject({ amount: 2, amountMax: 3, unit: 'clove', name: 'Knoblauch', note: 'fein gehackt' });
    expect(p('Olivenöl, 2 EL')).toMatchObject({ amount: 2, unit: 'tbsp', name: 'Olivenöl' });
    expect(p('500g Spaghetti')).toMatchObject({ amount: 500, unit: 'g', name: 'Spaghetti' });
    expect(p('eine Prise Salz')).toMatchObject({ amount: 1, unit: 'prise', name: 'Salz' });
    expect(p('2 cups of flour')).toMatchObject({ amount: 2, unit: 'cup', name: 'flour' });
    expect(p('Oregano , getrocknet')).toMatchObject({ name: 'Oregano', note: 'getrocknet' });
    expect(p('ca. 100 ml Sahne')).toMatchObject({ amount: 100, unit: 'ml', name: 'Sahne' });
    expect(p('Salz und Pfeffer').amount).toBeUndefined();
    expect(p('Pfeffer, nach Belieben').optional).toBe(true);
  });
  it('erkennt Abschnitte', () => {
    expect(p('# Für den Teig').section).toBe('Für den Teig');
    expect(p('Für die Soße:').section).toBe('Für die Soße');
  });
  it('setzt Plural-Markierungen passend', () => {
    expect(formatIngredient(p('3 Tomate (n)')).name).toBe('Tomaten');
    expect(formatIngredient(p('1 Zwiebel(n)')).name).toBe('Zwiebel');
    expect(formatIngredient(p('1 Zwiebel(n)'), { factor: 2 }).name).toBe('Zwiebeln');
    expect(formatIngredient(p('6 Ei (er)')).name).toBe('Eier');
    expect(formatIngredient(p('1 Prise Salz (n)')).name).toBe('Salz');
    expect(ingredientLine(p('1 Zwiebel'), { factor: 2 })).toBe('2 Zwiebeln');
    expect(ingredientLine(p('3 Eier'), { factor: 1 / 3 })).toBe('1 Ei');
    expect(ingredientLine(p('2 Knoblauchzehen'), { factor: 0.5 })).toBe('1 Knoblauchzehe');
    expect(ingredientLine(p('1 Apfel'), { factor: 3 })).toBe('3 Äpfel');
    expect(ingredientLine(p('1 Brühwürfel'), { factor: 2 })).toBe('2 Brühwürfel');
    expect(ingredientLine(p('1 große Tomate'), { factor: 2 })).toBe('2 große Tomaten');
  });
  it('skaliert und rundet küchentauglich', () => {
    expect(ingredientLine(p('200 g Mehl'), { factor: 1.5 })).toBe('300 g Mehl');
    expect(ingredientLine(p('1 EL Öl'), { factor: 0.5 })).toBe('½ EL Öl');
    expect(ingredientLine(p('3 Eier'), { factor: 0.5 })).toBe('1½ Eier');
    expect(ingredientLine(p('750 ml Milch'), { factor: 2 })).toBe('1,5 l Milch');
    expect(ingredientLine(p('2-3 Zehen Knoblauch'), { factor: 2 })).toBe('4–6 Zehen Knoblauch');
    expect(ingredientLine(p('1 cup sugar'), { system: 'metric' })).toBe('240 ml sugar');
  });
  it('erkennt Grundzutaten', () => {
    expect(isStaple(p('Salz und Pfeffer'))).toBe(true);
    expect(isStaple(p('1 l Wasser'))).toBe(true);
    expect(isStaple(p('200 g Butter'))).toBe(false);
  });
});

describe('Schritte', () => {
  const ings = ['500 g Spaghetti', '1 Zwiebel', '500 g Tomaten, passierte', '1 TL Gemüsebrühe', 'Zucker', 'Puderzucker'].map(parseIngredient);
  it('findet Zeiten, auch Bereiche und kombiniert', () => {
    const t = findTimers('10 Minuten köcheln, dann 1 Std. 20 Min. ruhen lassen, 20–25 Min. backen, eine halbe Stunde ziehen, 30 Sek. rühren');
    expect(t.map((h) => (h.seg as any).seconds)).toEqual([600, 4800, 1200, 1800, 30]);
    expect((t[2].seg as any).secondsMax).toBe(1500);
    expect(findTimers('Mindestens 2 Std. kühlen')).toHaveLength(1);
    expect(findTimers('3 Eier und 2 EL Mehl')).toHaveLength(0);
  });
  it('markiert Temperaturen, Mengen und Zutaten', () => {
    const segs = annotateStep('Den Ofen auf 180 °C vorheizen. Die Zwiebel mit 200 ml Brühe und den Tomaten 10 Minuten köcheln.', ings);
    const kinds = segs.filter((s) => s.k !== 'text').map((s) => s.k);
    expect(kinds).toEqual(['temp', 'ing', 'qty', 'ing', 'ing', 'timer']);
    const temp = segs.find((s) => s.k === 'temp') as any;
    expect(temp.f).toBe(356);
    expect((segs.find((s) => s.k === 'ing' && s.text === 'Brühe') as any)?.index).toBe(3);
  });
  it('bevorzugt die genaue Zutat', () => {
    expect(stepIngredientIndexes('Mit Puderzucker bestäuben.', ings)).toEqual([5]);
    expect(stepIngredientIndexes('Den Zucker einrieseln lassen.', ings)).toEqual([4]);
  });
  it('rechnet Fahrenheit um', () => {
    const s = annotateStep('Bake at 350°F for 25 minutes.', []);
    expect(s.find((x) => x.k === 'temp')).toMatchObject({ c: 175, from: 'F' });
  });
  it('gliedert Abschnitte', () => {
    expect(structureSteps(['# Teig', 'Mehl sieben.', 'Kneten.', '# Belag', 'Belegen.'])).toEqual([
      { text: 'Mehl sieben.', section: 'Teig', number: 1 }, { text: 'Kneten.', section: 'Teig', number: 2 }, { text: 'Belegen.', section: 'Belag', number: 3 },
    ]);
  });
  it('liest Dauern', () => {
    expect(parseDuration('PT1H30M')).toBe(90);
    expect(parseDuration('P0DT0H20M')).toBe(20);
    expect(parseDuration('1 Std. 20 Min.')).toBe(80);
    expect(parseDuration('45')).toBe(45);
    expect(formatMinutes(80)).toBe('1 Std. 20 Min.');
    expect(formatClock(65)).toBe('1:05');
    expect(formatClock(3725)).toBe('1:02:05');
  });
});

describe('Text-Import', () => {
  it('liest einen typischen eingefügten Text', () => {
    const r = parseRecipeText(`Omas Kartoffelsalat
Für 4 Personen
Zubereitungszeit: 20 Min.

Zutaten
1 kg Kartoffeln, festkochend
1 Zwiebel
Für das Dressing:
200 ml Brühe
3 EL Essig

Zubereitung
1. Kartoffeln 20 Minuten kochen.
2. Zwiebel würfeln und mit Brühe aufkochen.
3. Alles mischen und
ziehen lassen.

Tipp
Schmeckt am nächsten Tag noch besser.`);
    expect(r.title).toBe('Omas Kartoffelsalat');
    expect(r.servings).toBe(4);
    expect(r.prepMin).toBe(20);
    expect(r.ingredients).toEqual(['1 kg Kartoffeln, festkochend', '1 Zwiebel', '# Für das Dressing', '200 ml Brühe', '3 EL Essig']);
    expect(r.steps).toEqual(['Kartoffeln 20 Minuten kochen.', 'Zwiebel würfeln und mit Brühe aufkochen.', 'Alles mischen und ziehen lassen.']);
    expect(r.notes).toBe('Schmeckt am nächsten Tag noch besser.');
  });
  it('versteht Markdown mit Kopfdaten (eigener Export) verlustfrei', () => {
    const base = sanitizeRecipe({ title: 'Pasta al Limone', servings: 2, prepMin: 5, cookMin: 15, tags: ['Pasta', 'Schnell'], ingredients: ['200 g Spaghetti', '# Soße', '1 Zitrone, Abrieb und Saft'], steps: ['Nudeln kochen.', 'Zitrone abreiben.'], notes: 'Mit Pfeffer.', sourceUrl: 'https://example.org/pasta' });
    const back = parseRecipeText(recipeToMarkdown(base));
    expect(back.title).toBe('Pasta al Limone');
    expect(back.servings).toBe(2);
    expect(back.tags).toEqual(['Pasta', 'Schnell']);
    expect(back.ingredients).toEqual(['200 g Spaghetti', '# Soße', '1 Zitrone, Abrieb und Saft']);
    expect(back.steps).toEqual(['Nudeln kochen.', 'Zitrone abreiben.']);
    expect(back.sourceUrl).toBe('https://example.org/pasta');
  });
  it('liest Nährwerttext', () => {
    expect(parseNutritionText('Kohlenhydrate: 93,39g,\nFett: 3,70g,\nServiergröße: 1,\nKalorien: 484 kcal,\nProtein: 17,16g')).toEqual({ carbs: '93,39g', fat: '3,70g', servingSize: '1', calories: '484 kcal', protein: '17,16g' });
  });
});

const CRUMB = {
  duration: 10, cookingDuration: 15, serves: 4, defaultScale: 1, name: 'Spaghetti Napoli', uuid: 'ABC-1', isPublicRecipe: false, folderIDs: [], webLink: 'https://www.example.org/napoli', sourceName: 'Example',
  tags: [{ uuid: 't1', name: 'Pasta', color: '#FC7C59' }], images: ['/9j/' + 'A'.repeat(200)], neutritionalInfo: 'Kalorien: 484 kcal,\nProtein: 17,16g',
  steps: [{ uuid: 's2', order: 1, isSection: false, step: 'Sauce kochen.' }, { uuid: 's0', order: 0, isSection: true, step: 'Zubereitung' }, { uuid: 's1', order: 0.5, isSection: false, step: 'Nudeln kochen.' }],
  ingredients: [
    { uuid: 'i1', order: 1, quantity: { quantityType: 'ITEM', amount: 1 }, ingredient: { uuid: 'x', name: 'Zwiebel (n)' } },
    { uuid: 'i0', order: 0, quantity: { quantityType: 'GRAMS', amount: 500 }, ingredient: { uuid: 'y', name: 'Spaghetti' } },
    { uuid: 'i2', order: 2, quantity: { quantityType: 'TABLESPOON', amount: 2, secondaryAmount: 3 }, ingredient: { uuid: 'z', name: 'Olivenöl' } },
    { uuid: 'i3', order: 3, ingredient: { uuid: 'w', name: 'Salz und Pfeffer' } },
    { uuid: 'i4', order: 4, quantity: { quantityType: 'TEASPOON', amount: 0.5 }, ingredient: { uuid: 'v', name: 'Zucker' } },
  ],
};

describe('Formate anderer Apps', () => {
  it('.crumb', () => {
    const r = fromCrumb(CRUMB);
    expect(r).toMatchObject({ title: 'Spaghetti Napoli', servings: 4, prepMin: 10, cookMin: 15, sourceUrl: 'https://www.example.org/napoli', sourceName: 'Example', sourceUid: 'crumb:ABC-1', tags: ['Pasta'], tagColors: { Pasta: '#FC7C59' } });
    expect(r.ingredients).toEqual(['500 g Spaghetti', '1 Zwiebel (n)', '2–3 EL Olivenöl', 'Salz und Pfeffer', '½ TL Zucker']);
    expect(r.steps).toEqual(['# Zubereitung', 'Nudeln kochen.', 'Sauce kochen.']);
    expect(r.nutrition.calories).toBe('484 kcal');
    expect(r.images[0].startsWith('data:image/jpeg;base64,/9j/')).toBe(true);
    expect(recipesFromJson(CRUMB)).toHaveLength(1);
  });
  it('erkennt leere Webimporte und Bot-Seiten', () => {
    const r = fromCrumb({ name: 'Checking Your Browser...', uuid: 'q', webLink: 'https://x.example/r', steps: [], ingredients: [], folderIDs: [], images: [], tags: [] });
    expect(r.warnings).toEqual(['empty_web', 'blocked_page']);
  });
  it('Paprika', () => {
    const r = fromPaprika({ name: 'Brot', ingredients: '500 g Mehl\n10 g Salz', directions: 'Kneten.\n\nBacken.', servings: '1 Laib', prep_time: '15 mins', cook_time: '1 hr', categories: ['Backen'], rating: 4, photo_data: 'iVBOR' + 'A'.repeat(200), uid: 'P1', source_url: 'https://example.org/brot' });
    expect(r).toMatchObject({ title: 'Brot', servings: 1, prepMin: 15, cookMin: 60, rating: 4, tags: ['Backen'], steps: ['Kneten.', 'Backen.'] });
    expect(r.images[0].startsWith('data:image/png')).toBe(true);
  });
  it('Mela', () => {
    const r = fromMela({ id: 'M1', title: 'Curry', text: 'Schnell.', ingredients: '# Basis\n1 Dose Kokosmilch', instructions: '1. Anbraten\n2. Köcheln', yield: '4 Portionen', prepTime: '10 min', cookTime: '20 min', categories: ['Indisch'], favorite: true, images: [], link: 'https://example.org/curry' });
    expect(r).toMatchObject({ title: 'Curry', servings: 4, ingredients: ['# Basis', '1 Dose Kokosmilch'], steps: ['Anbraten', 'Köcheln'], favorite: true, yieldText: '' });
  });
});

const LD_PAGE = `<!doctype html><html><head><title>Kaiserschmarrn | Example</title>
<meta property="og:image" content="/img/og.jpg"><meta property="og:site_name" content="Example Kitchen">
<script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"WebPage"},{"@type":["Recipe"],"name":"Kaiserschmarrn &amp; Röster","recipeYield":["4","4 Portionen"],"prepTime":"PT15M","cookTime":"PT20M","totalTime":"PT35M",
"image":[{"@type":"ImageObject","url":"https://cdn.example/k.jpg"}],"recipeIngredient":["4 Eier","250 ml Milch","125 g Mehl"],
"recipeInstructions":[{"@type":"HowToSection","name":"Teig","itemListElement":[{"@type":"HowToStep","text":"Eier trennen."},{"@type":"HowToStep","text":"Teig rühren."}]},{"@type":"HowToStep","text":"In der Pfanne 5 Minuten backen."}],
"keywords":"Österreich, Süßspeise","nutrition":{"@type":"NutritionInformation","calories":"420 kcal"}}]}</script></head><body></body></html>`;

describe('Webseiten-Import', () => {
  it('JSON-LD mit Graph, Abschnitten und Bild', () => {
    const r = parseRecipePage(LD_PAGE, 'https://example.org/kaiserschmarrn');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.via).toBe('jsonld');
    expect(r.recipe).toMatchObject({ title: 'Kaiserschmarrn & Röster', servings: 4, prepMin: 15, cookMin: 20, totalMin: null, sourceName: 'Example Kitchen', imageUrl: 'https://cdn.example/k.jpg' });
    expect(r.recipe.steps).toEqual(['# Teig', 'Eier trennen.', 'Teig rühren.', 'In der Pfanne 5 Minuten backen.']);
    expect(r.recipe.tags).toEqual(['Österreich', 'Süßspeise']);
    expect(r.recipe.nutrition.calories).toBe('420 kcal');
    expect(r.recipe.images).toContain('https://example.org/img/og.jpg');
  });
  it('Microdata', () => {
    const html = `<html><body><div itemscope itemtype="http://schema.org/Recipe"><h1 itemprop="name">Linsensuppe</h1>
      <meta itemprop="prepTime" content="PT10M"><img itemprop="image" src="https://cdn.example/l.jpg">
      <ul><li itemprop="recipeIngredient">200 g Linsen</li><li itemprop="recipeIngredient">1 l Brühe</li></ul>
      <div itemprop="recipeInstructions"><p>Linsen waschen.</p><p>30 Minuten kochen.</p></div></div></body></html>`;
    const r = parseRecipePage(html, 'https://example.org/linsen');
    expect(r.ok && r.via).toBe('microdata');
    if (!r.ok) return;
    expect(r.recipe).toMatchObject({ title: 'Linsensuppe', prepMin: 10, ingredients: ['200 g Linsen', '1 l Brühe'], imageUrl: 'https://cdn.example/l.jpg' });
    expect(r.recipe.steps).toEqual(['Linsen waschen.', '30 Minuten kochen.']);
  });
  it('Seitentext ohne strukturierte Daten', () => {
    const html = `<html><head><meta property="og:title" content="Bananenbrot"><meta property="og:image" content="https://cdn.example/b.jpg"></head><body><nav>Menü</nav><article><h1>Bananenbrot</h1><p>Saftig.</p>
      <h2>Zutaten</h2><ul><li>3 Bananen</li><li>200 g Mehl</li><li>1 TL Natron</li></ul><h2>Zubereitung</h2><ol><li>Bananen zerdrücken.</li><li>Alles verrühren und 50 Minuten backen.</li></ol></article></body></html>`;
    const r = parseRecipePage(html, 'https://blog.example/bananenbrot');
    expect(r.ok && r.via).toBe('text');
    if (!r.ok) return;
    expect(r.recipe).toMatchObject({ title: 'Bananenbrot', ingredients: ['3 Bananen', '200 g Mehl', '1 TL Natron'], steps: ['Bananen zerdrücken.', 'Alles verrühren und 50 Minuten backen.'], imageUrl: 'https://cdn.example/b.jpg' });
  });
  it('erkennt Bot-Schutz', () => {
    const html = '<html><head><title>Just a moment...</title></head><body><div id="cf-chl-widget"></div></body></html>';
    expect(isBlockedPage(html)).toBe(true);
    expect(parseRecipePage(html, 'https://x.example')).toEqual({ ok: false, reason: 'blocked' });
  });
});

describe('Export', () => {
  const r = sanitizeRecipe({ title: 'Pfannkuchen', servings: 2, ingredients: ['2 Eier', '250 ml Milch', '# Topping', 'Zucker'], steps: ['Verrühren.', 'Ausbacken.'], prepMin: 10, sourceUrl: 'https://example.org/p' });
  it('als Text, skaliert', () => {
    const txt = recipeToText(r, { servings: 4 });
    expect(txt).toContain('Pfannkuchen\n4 Portionen · Vorbereitung 10 Min.');
    expect(txt).toContain('• 4 Eier\n• 500 ml Milch\n\nTopping:\n• Zucker');
    expect(txt).toContain('1. Verrühren.\n2. Ausbacken.');
    expect(txt.trim().endsWith('https://example.org/p')).toBe(true);
  });
});


import { timerLabel } from '../shared/recipe/steps';
describe('Timer-Namen', () => {
  it('nimmt den Text nach der Zeitangabe', () => {
    const t = 'Die Brühe dazugeben und 10 Minuten bei geringer Hitze kochen lassen. Dann würzen.';
    const end = t.indexOf('Minuten') + 'Minuten'.length;
    expect(timerLabel(t, end, 'Schritt 2')).toBe('Bei geringer Hitze kochen lassen');
    const u = 'Weitere 5 Minuten garen.';
    expect(timerLabel(u, u.indexOf('garen') - 1, 'Schritt 3')).toBe('Schritt 3: Garen');
    expect(timerLabel('20 Minuten.', 10, 'Schritt 1')).toBe('Schritt 1');
  });
});

import { combineSpecs, recipesOfSpec } from '../shared/recipe/combine';
describe('Einkaufsliste: Angaben zusammenführen', () => {
  it('rechnet passende Mengen zusammen und merkt sich die Rezepte', () => {
    expect(combineSpecs('500 g · für Pizza', '200 g · für Kuchen')).toBe('700 g · für Pizza, Kuchen');
    expect(combineSpecs('800 g · für A', '400 g · für B')).toBe('1,2 kg · für A, B');
    expect(combineSpecs('2 · für A', '3 · für B')).toBe('5 · für A, B');
    expect(combineSpecs('1 l · für A', '250 ml · für B')).toBe('1,25 l · für A, B');
    expect(combineSpecs('2 EL · für A', '100 g · für B')).toBe('2 EL + 100 g · für A, B');
    expect(combineSpecs('1 kg', 'bio')).toBe('1 kg · bio');
    expect(recipesOfSpec('700 g · für Pizza, Kuchen')).toEqual(['Pizza', 'Kuchen']);
  });
});

describe('Text-Import: Portionen ohne Überschrift', () => {
  const rest = '\n\nZutaten:\n250 g Mehl\n3 Eier\n\nZubereitung:\n1. Verrühren.\n2. Ausbacken.';
  it.each([['4 Portionen', 4], ['Für 2-3 Personen', 2], ['Serves 6 people', 6], ['1 Portion', 1]])('%s', (line, n) => {
    const r = parseRecipeText(`Pfannkuchen\n${line}${rest}`);
    expect(r).toMatchObject({ title: 'Pfannkuchen', servings: n, ingredients: ['250 g Mehl', '3 Eier'] });
    expect(r.steps).toHaveLength(2);
  });
  it('auch unter der Überschrift „Zutaten“', () => {
    expect(parseRecipeText('Suppe\nZutaten\n4 Portionen\n1 kg Kartoffeln\nZubereitung\nKochen.')).toMatchObject({ servings: 4, ingredients: ['1 kg Kartoffeln'] });
  });
});
