import { describe, it, expect } from 'vitest';
import { Matcher } from '../shared/matcher';
import { parseInput, parseEntry, splitInput, scaleQuantity } from '../shared/parser';
import { builtinCatalog } from '../shared/catalog';

const m = Matcher.fromCatalog(builtinCatalog);

describe('splitInput', () => {
  it('trennt Kommas, "und" und Zeilen', () => {
    expect(splitInput('Äpfel, Bananen und Brot')).toEqual(['Äpfel', 'Bananen', 'Brot']);
    expect(splitInput('- Milch\n- Eier\n* Butter')).toEqual(['Milch', 'Eier', 'Butter']);
    expect(splitInput('Salz; Pfeffer & Zucker')).toEqual(['Salz', 'Pfeffer', 'Zucker']);
  });
});

describe('parseEntry', () => {
  it('erkennt Menge und Einheit vorne', () => {
    const p = parseEntry('2 kg Äpfel', m);
    expect(p.item?.id).toBe('aepfel');
    expect(p.quantity).toBe('2 kg');
    expect(p.spec).toBe('2 kg');
  });
  it('erkennt "3x Milch fettarm" mit Angabe', () => {
    const p = parseEntry('3x Milch fettarm', m);
    expect(p.amount).toBe(3);
    expect(['milch', 'fettarme-milch']).toContain(p.item?.id);
  });
  it('erkennt Zahlwörter und Einheiten im Plural', () => {
    const p = parseEntry('zwei Packungen Nudeln', m);
    expect(p.item?.id).toBe('nudeln');
    expect(p.amount).toBe(2);
    expect(p.quantity).toBe('2 Packungen');
  });
  it('erkennt nachgestellte Mengen', () => {
    const p = parseEntry('Milch 2l', m);
    expect(p.item?.id).toBe('milch');
    expect(p.quantity).toBe('2 l');
    expect(parseEntry('Eier x10', m).amount).toBe(10);
  });
  it('trennt Zusatzangaben vom Artikel', () => {
    const p = parseEntry('Milch laktosefrei 1,5%', m);
    expect(p.name).toMatch(/Milch/);
    const q = parseEntry('Bio Bananen', m);
    expect(q.item?.id).toBe('bananen');
    expect(q.note).toBe('Bio');
  });
  it('erkennt Dezimalzahlen und Brüche', () => {
    expect(parseEntry('1,5 l Apfelsaft', m).quantity).toBe('1,5 l');
    expect(parseEntry('½ kg Hackfleisch', m).quantity).toBe('½ kg');
    expect(parseEntry('eine Gurke', m).amount).toBe(1);
  });
  it('lässt unbekannte Artikel als Freitext stehen', () => {
    const p = parseEntry('Schraubzwingen-Adapter XL', m);
    expect(p.name).toBe('Schraubzwingen-Adapter XL');
    expect(p.item).toBeUndefined();
    const c = parseEntry('Dinkelvollkornbrötchen', m);
    expect(c.name).toBe('Dinkelvollkornbrötchen');
    expect(c.hint?.i).toBe('wholemeal-rolls');
    expect(parseEntry('Milhc', m).item?.id).toBe('milch');
  });
});

describe('parseInput', () => {
  it('zerlegt ganze Sätze', () => {
    const r = parseInput('2 kg Äpfel, 3x Milch und zwei Packungen Nudeln', m);
    expect(r.map((x) => x.item?.id)).toEqual(['aepfel', 'milch', 'nudeln']);
  });
  it('versteht englische Eingaben', () => {
    const r = parseInput('2 bottles of wine and some apples', m);
    expect(r.length).toBe(2);
  });
});

describe('scaleQuantity', () => {
  it('skaliert Mengen', () => {
    expect(scaleQuantity('200 g', 1.5)).toBe('300 g');
    expect(scaleQuantity('2 EL', 2)).toBe('4 EL');
    expect(scaleQuantity('1 Prise', 0.5)).toBe('½ Prise');
  });
});

describe('scaleEntry', () => {
  it('skaliert mit Plural und Einheitenwechsel', async () => {
    const { scaleEntry } = await import('../shared/parser');
    expect(scaleEntry(parseEntry('1 Prise Salz', m), 2)).toBe('2 Prisen');
    expect(scaleEntry(parseEntry('500 ml Milch', m), 2)).toBe('1 l');
    expect(scaleEntry(parseEntry('3 Eier', m), 2)).toBe('6');
  });
});

import { splitInput as splitInputDecimal } from '../shared/parser';
describe('Dezimalkomma', () => {
  it('trennt nicht in „1,5 kg“, aber zwischen Artikeln', () => {
    expect(splitInputDecimal('1,5 kg Kartoffeln, 0,5 l Sahne')).toEqual(['1,5 kg Kartoffeln', '0,5 l Sahne']);
    expect(splitInputDecimal('Eier,2 Milch')).toEqual(['Eier', '2 Milch']);
    expect(splitInputDecimal('Milch 3,5 %, Brot')).toEqual(['Milch 3,5 %', 'Brot']);
  });
});
