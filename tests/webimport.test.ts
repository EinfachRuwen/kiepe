import { describe, it, expect } from 'vitest';
import { parseRecipePage } from '../shared/recipe/html';
import { cleanText, decodeEntities } from '../shared/recipe/model';
import { recipeFromPage } from '../worker/recipes';

describe('Webseiten-Import', () => {
  it('löst benannte Entities auf (Umlaute, ß, Akzente)', () => {
    expect(decodeEntities('3 &Auml;pfel, &Ouml;l, Gr&uuml;&szlig;e, Cr&egrave;me &amp; mehr')).toBe('3 Äpfel, Öl, Grüße, Crème & mehr');
    expect(cleanText('&amp;auml;')).toBe('ä');
    expect(decodeEntities('&unbekannt; &#252; &#xFC;')).toBe('&unbekannt; ü ü');
  });

  it('Microdata: Titel aus dem Rezept, nicht aus Brotkrumen oder Kommentaren', () => {
    const html = `<html><body><div itemscope itemtype="https://schema.org/Recipe">
      <ol itemscope itemtype="https://schema.org/BreadcrumbList"><li itemprop="itemListElement" itemscope itemtype="https://schema.org/ListItem"><span itemprop="name">Startseite</span></li></ol>
      <h1 itemprop="name">Bratapfelmarmelade</h1>
      <ul><li itemprop="recipeIngredient">3500 g &Auml;pfel</li><li itemprop="recipeIngredient">&Ouml;l</li></ul>
      <div itemprop="recipeInstructions">Äpfel mit Öl bepinseln und im Rohr braten.</div>
      <div itemprop="comment" itemscope itemtype="https://schema.org/Comment"><meta itemprop="name" content="Gast"></div>
    </div></body></html>`;
    const r = parseRecipePage(html, 'https://i.example/bratapfel');
    expect(r.ok && r.recipe.title).toBe('Bratapfelmarmelade');
    expect(r.ok && r.recipe.ingredients).toEqual(['3500 g Äpfel', 'Öl']);
  });

  it('ergänzt fehlende Schritte aus dem Zubereitungs-Block (Jetpack-Rezepte)', () => {
    const html = `<html><body><div itemscope itemtype="https://schema.org/Recipe"><h3 itemprop="name">Pecan Pie Bars</h3>
      <ul><li itemprop="recipeIngredient">300 g butter</li><li itemprop="recipeIngredient">275 g flour</li></ul>
      <div class="jetpack-recipe-directions e-instructions"><p><strong>Heat oven:</strong> To 350°F. Line the pan with parchment.</p>
      <p><strong>Make the crust:</strong> Melt the butter and stir in the flour until smooth.</p></div></div></body></html>`;
    const r = parseRecipePage(html, 'https://sk.example/pecan');
    expect(r.ok && r.recipe.steps).toEqual(['Heat oven: To 350°F. Line the pan with parchment.', 'Make the crust: Melt the butter and stir in the flour until smooth.']);
  });

  it('liest Kacheln und Bewertungen nicht als Rezept', () => {
    const html = `<html><body><main><h2>Backen ohne Zucker</h2><ul><li>5</li><li>(19)</li><li>15 Min.</li></ul>
      <h2>Zubereitung</h2><p>Low-Carb-Milchschnitte</p></main></body></html>`;
    expect(parseRecipePage(html, 'https://e.example/backen').ok).toBe(false);
  });

  it('nimmt Fehler- und Bot-Schutzseiten nicht als Rezept', () => {
    const page = `<html><body><main><h1>Seite nicht gefunden</h1><h2>Zutaten</h2><ul><li>200 g Mehl</li><li>2 Eier</li></ul>
      <h2>Zubereitung</h2><p>Die gesuchte Seite existiert nicht. Möglicherweise haben Sie sich vertippt.</p></main></body></html>`;
    expect(() => recipeFromPage({ html: page, url: 'https://x.example/a', status: 404 }, 'https://x.example/a')).toThrow(/gibt es nicht/);
    expect(() => recipeFromPage({ html: page, url: 'https://x.example/a', status: 403 }, 'https://x.example/a')).toThrow(/keine automatischen Abrufe/);
    expect(recipeFromPage({ html: page, url: 'https://x.example/a', status: 200 }, 'https://x.example/a').via).toBe('text');
  });

  it('entfernt Markdown-Escapes aus Rezeptdaten', () => {
    const ld = { '@type': 'Recipe', name: 'Reis', recipeIngredient: ['150 g Reis'], recipeInstructions: ['300 ml Wasser\\* erhitzen.'] };
    const r = parseRecipePage(`<script type="application/ld+json">${JSON.stringify(ld)}</script>`, 'https://h.example/reis');
    expect(r.ok && r.recipe.steps).toEqual(['300 ml Wasser* erhitzen.']);
  });
});
