import { describe, it, expect } from 'vitest';
import { classifyLine, netLines, bonExtras, strictCatalog, textKey, sameAbbreviated, articleName, articleKey, stableId, mayReassign, storeKey } from '../shared/products';
import { Matcher } from '../shared/matcher';
import { builtinCatalog } from '../shared/catalog';

const matcher = new Matcher(builtinCatalog.items.filter((i) => !i.hidden));
const cat = (s: string) => strictCatalog(matcher, s)?.item.id ?? null;

describe('Bon-Zeilen einordnen', () => {
  it('erkennt Rabatte, Pfand, Pfandrückgabe, Tüten und Summen', () => {
    expect(classifyLine('Lidl Plus Rabatt', -50)).toBe('discount');
    expect(classifyLine('Preisvorteil', -30)).toBe('discount');
    expect(classifyLine('Aktionsrabatt', -10)).toBe('discount');
    expect(classifyLine('Kaufland Card XTRA Rabatt', -39)).toBe('discount');
    expect(classifyLine('RABATT 20%', -22)).toBe('discount');
    expect(classifyLine('Pfand', 25)).toBe('deposit');
    expect(classifyLine('Pfand 0,25 EM', 25)).toBe('deposit');
    expect(classifyLine('Pfandartikel', 300)).toBe('deposit');
    expect(classifyLine('Einwegpfand', 25)).toBe('deposit');
    expect(classifyLine('Pfandrückgabe', -125)).toBe('deposit_return');
    expect(classifyLine('Leergut Getränke', -658)).toBe('deposit_return');
    expect(classifyLine('Pfand', -25)).toBe('deposit_return');
    expect(classifyLine('Papiertragetasche', 20)).toBe('bag');
    expect(classifyLine('Kleine Papiertasche', 20)).toBe('bag');
    expect(classifyLine('Permanent-Tragetasche', 59)).toBe('bag');
    expect(classifyLine('Summe', 2345)).toBe('other');
    expect(classifyLine('Papiertragetasc', 20)).toBe('bag');
    expect(classifyLine('KnotenbeutelO&G', 1)).toBe('bag');
  });
  it('lässt echte Produkte Produkte sein', () => {
    for (const s of ['Mineralwasser medium', 'Kartoffeltaschen Spinat', 'Apfeltasche Veg', 'Prof. Butterbrottüten 80St', 'Ivorell Pfirsi 0,5l+0,25€Pfand', 'Taschentücherbox', 'Gutschein-Karte'])
      expect(classifyLine(s, 199)).toBe('product');
    expect(classifyLine('Gouda gerieben', 0)).toBe('product');
  });
  it('verrechnet Rabatte mit der Zeile darüber, nie unter 0, nicht bei Bon-Rabatten', () => {
    const r = netLines([
      { text: 'Edamer Scheiben', priceCents: 199 }, { text: 'Lidl Plus Rabatt', priceCents: -50 },
      { text: 'Mineralwasser medium', priceCents: 19 }, { text: 'Pfand 0,25 EM', priceCents: 25 }, { text: 'Preisvorteil', priceCents: -40 },
      { text: 'Rabatt (Differenz zum Bon-Betrag)', priceCents: -100 },
    ]);
    expect(r.map((x) => x.kind)).toEqual(['product', 'discount', 'product', 'deposit', 'discount', 'discount']);
    expect(r[0]).toMatchObject({ netCents: 149, discountCents: 50 });
    expect(r[2]).toMatchObject({ netCents: 0, discountCents: 19 });
    expect(bonExtras(r.map((x) => x.line))).toEqual({ savedCents: 190, depositCents: 25, depositReturnCents: 0 });
  });
});

describe('Strenge Katalog-Zuordnung', () => {
  it('nimmt ganze Namen und Namen mit beschreibenden Wörtern', () => {
    expect(cat('Paprika rot')).toBe('paprika');
    expect(cat('Banane lose')).toBe('bananen');
    expect(cat('Eier 10er Freilandhaltung')).toBe('eier');
    expect(cat('Edamer Scheiben')).toBe('edamer');
    expect(cat('H-MILCH 1,5% 1L')).toBe('milch');
    expect(cat('Zucchini')).toBe('zucchini');
  });
  it('nimmt keine einzelnen Wörter aus anderen Produkten', () => {
    expect(cat('Stapelchips Paprika')).not.toBe('paprika');
    expect(cat('Tuc Paprika')).toBeNull();
    expect(cat('Erdbeer-Konfitüre')).not.toBe('erdbeeren');
    expect(cat('Anti-Schuppen-Shampoo Apfel')).not.toBe('aepfel');
    expect(cat('Nuss-Nougat-Creme')).not.toBe('salbe');
    expect(cat('Kokosdessert Kirsche')).toBeNull();
    expect(cat('Rügenwalder Mühle Veganer Grillgemüse-Spicker')).toBeNull();
  });
});

describe('Schlüssel', () => {
  it('fasst Schreibvarianten zusammen', () => {
    expect(textKey('Vollkorn-Sandwichtoast')).toBe(textKey('Vollkorn Sandwich Toast'));
    expect(sameAbbreviated('Eier 10er Freilandh.', 'Eier 10er Freilandhaltung')).toBe(true);
    expect(sameAbbreviated('Joghurt Erdbeere', 'Joghurt Heidelbeere')).toBe(false);
    expect(sameAbbreviated('Paprika', 'Paprikachips')).toBe(false);
    expect(storeKey('REWE')).toBe(storeKey('Rewe'));
  });
  it('macht aus Listennamen das eigene Wort', () => {
    expect(articleName('Backpapier (nur falls keins mehr da)')).toBe('Backpapier');
    expect(articleKey('Veggie-Aufschnitt (2 Packungen)')).toBe('veggie aufschnitt');
  });
  it('stabile IDs', () => {
    expect(stableId('pr', 'a', 'b')).toBe(stableId('pr', 'a', 'b'));
    expect(stableId('pr', 'a', 'b')).not.toBe(stableId('pr', 'ab', ''));
    expect(stableId('pr', 'x')).toMatch(/^pr_[0-9a-z]{14}$/);
  });
  it('bestätigte Zuordnungen schlagen automatische', () => {
    expect(mayReassign(null, 'catalog')).toBe(true);
    expect(mayReassign('catalog', 'list')).toBe(true);
    expect(mayReassign('list', 'ai')).toBe(false);
    expect(mayReassign('manual', 'list')).toBe(false);
    expect(mayReassign('manual', 'manual')).toBe(true);
  });
});
