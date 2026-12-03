import { describe, it, expect } from 'vitest';
import { swipeIntent, swipeAxis, swipeOffset, SWIPE_THRESHOLD } from '../web/src/lib/swipe';
import { applyStoreAnswers, markAsked, wasAsked } from '../web/src/lib/storeQuestions';
import { sortCardsFor } from '../web/src/lib/storeQuestions';
import { builtinCatalog } from '../shared/catalog';

describe('Wischgesten', () => {
  it('Schwelle ist 35 % der Zeilenbreite', () => {
    expect(SWIPE_THRESHOLD).toBe(0.35);
    expect(swipeIntent(100, 300)).toBeNull();
    expect(swipeIntent(104, 300)).toBeNull();
    expect(swipeIntent(105, 300)).toBe('right');
    expect(swipeIntent(-105, 300)).toBe('left');
    expect(swipeIntent(-104, 300)).toBeNull();
  });
  it('ohne Breite keine Geste', () => expect(swipeIntent(500, 0)).toBeNull());
  it('Achse: senkrecht scrollt, waagerecht wischt', () => {
    expect(swipeAxis(4, 4)).toBeNull();
    expect(swipeAxis(30, 5)).toBe('h');
    expect(swipeAxis(20, 20)).toBe('v');
    expect(swipeAxis(2, -40)).toBe('v');
  });
  it('Versatz bleibt in der Zeilenbreite (kein Überschwingen)', () => {
    expect(swipeOffset(50, 300)).toBe(50);
    expect(swipeOffset(900, 300)).toBe(300);
    expect(swipeOffset(-900, 300)).toBe(-300);
  });
});

const base = ['fruit_veg', 'bread', 'dairy', 'frozen', 'staples', 'beverages', 'alcohol', 'other'];
describe('Ladenfragen → Reihenfolge', () => {
  it('ohne Antworten bleibt alles', () => expect(applyStoreAnswers(base, {})).toEqual(base));
  it('Bäcker am Eingang / bei den Kassen / keiner', () => {
    expect(applyStoreAnswers(base, { bakery: 'entrance' })[0]).toBe('bread');
    expect(applyStoreAnswers(base, { bakery: 'checkout' }).at(-1)).toBe('bread');
    expect(applyStoreAnswers(base, { bakery: 'none' })).toEqual(base);
  });
  it('Getränke (mit Alkohol) als Block zuerst oder zuletzt', () => {
    expect(applyStoreAnswers(base, { drinks: 'first' }).slice(0, 2)).toEqual(['beverages', 'alcohol']);
    expect(applyStoreAnswers(base, { drinks: 'last' }).slice(-2)).toEqual(['beverages', 'alcohol']);
  });
  it('Tiefkühlung in der Mitte oder am Ende', () => {
    const mid = applyStoreAnswers(base, { frozen: 'middle' });
    expect(mid.indexOf('frozen')).toBe(Math.floor((base.length - 1) / 2));
    expect(applyStoreAnswers(base, { frozen: 'end' }).at(-1)).toBe('frozen');
  });
  it('alle drei zusammen: nichts geht verloren, nichts doppelt', () => {
    const o = applyStoreAnswers(base, { bakery: 'entrance', drinks: 'last', frozen: 'middle' });
    expect([...o].sort()).toEqual([...base].sort());
    expect(o[0]).toBe('bread');
    expect(o.slice(-2)).toEqual(['beverages', 'alcohol']);
  });
  it('fehlende Bereiche werden nicht erfunden', () => {
    expect(applyStoreAnswers(['dairy', 'other'], { bakery: 'entrance', frozen: 'end', drinks: 'first' })).toEqual(['dairy', 'other']);
  });
  it('arbeitet mit den echten Katalog-Bereichen', () => {
    const ids = builtinCatalog.categories.map((c) => c.id);
    const o = applyStoreAnswers(ids, { bakery: 'entrance', drinks: 'last', frozen: 'end' });
    expect(o.length).toBe(ids.length);
    expect(o[0]).toBe('bread');
  });
  it('wird pro Laden gemerkt', () => {
    const m = new Map<string, string>();
    const ls = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
    expect(wasAsked('s1', ls)).toBe(false);
    markAsked('s1', ls);
    expect(wasAsked('s1', ls)).toBe(true);
    expect(wasAsked('s2', ls)).toBe(false);
  });
});

describe('Kundenkarte zum Laden', () => {
  const card = (name: string) => ({ id: name, name, code: '1', format: 'code128' as const, color: '#000', note: '' });
  it('passende Karte zuerst', () => {
    const r = sortCardsFor([card('dm'), card('Rewe Bonus'), card('Payback')], 'Rewe Südstadt');
    expect(r[0].name).toBe('Rewe Bonus');
    expect(r).toHaveLength(3);
  });
  it('ohne Treffer bleibt die Reihenfolge', () => expect(sortCardsFor([card('dm'), card('Payback')], 'Lidl').map((c) => c.name)).toEqual(['dm', 'Payback']));
});
