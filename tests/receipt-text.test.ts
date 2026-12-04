import { describe, it, expect } from 'vitest';
import { parseReceiptText } from '../shared/receipt-text';

describe('Kassenbon aus Text', () => {
  it('Kaufland: Artikel, Mengenzeile danach, Rabatt, Pfand, Summe, Datum', () => {
    const r = parseReceiptText(`Kaufland Stuttgart
Musterstr. 1
Tel. 0711 123456
EUR
Milch 1,5% 1L 0,99 A
Bananen 1,58 A
2 x 0,79
Gouda jung 2,49 A
Preisvorteil -0,50 A
Pfand 0,25 A
Bio Möhren
0,512 kg x 2,49 EUR/kg
Bio Möhren 1,27 A
Summe 6,08
Kartenzahlung 6,08
MwSt A 7% 0,40
04.12.2026 18:23 Bon-Nr. 4711`);
    expect(r.merchant).toBe('Kaufland');
    expect(r.date).toBe('2026-12-04');
    expect(r.totalCents).toBe(608);
    expect(r.lines).toEqual([
      { name: 'Milch 1,5% 1L', priceCents: 99, quantity: null },
      { name: 'Bananen', priceCents: 158, quantity: 2 },
      { name: 'Gouda jung', priceCents: 199, quantity: null },
      { name: 'Bio Möhren', priceCents: 127, quantity: null },
    ]);
  });

  it('dm: Steuerkennzeichen als Ziffer, Menge davor, SUMME EUR', () => {
    const r = parseReceiptText(`dm-drogerie markt GmbH + Co. KG
2 x 0,65
Balea Duschgel 1,30 1
alverde Shampoo 2,45 1
SUMME EUR 3,75
Datum: 03.12.26 Uhrzeit: 17:01`);
    expect(r).toMatchObject({ merchant: 'dm', date: '2026-12-03', totalCents: 375 });
    expect(r.lines).toEqual([{ name: 'Balea Duschgel', priceCents: 130, quantity: 2 }, { name: 'alverde Shampoo', priceCents: 245, quantity: null }]);
  });

  it('Lidl: Name ohne Preis, Menge mit Zeilenpreis darunter; zu zahlen', () => {
    const r = parseReceiptText(`LIDL
Joghurt Natur
3 x 0,49 1,47 A
Brot 1,29 A
zu zahlen 2,76`);
    expect(r.merchant).toBe('Lidl');
    expect(r.lines).toEqual([{ name: 'Joghurt Natur', priceCents: 147, quantity: 3 }, { name: 'Brot', priceCents: 129, quantity: null }]);
    expect(r.totalCents).toBe(276);
  });

  it('Text ohne Bon liefert nichts', () => {
    expect(parseReceiptText('Hallo Welt').lines).toEqual([]);
  });
});
