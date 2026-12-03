import { describe, it, expect } from 'vitest';
import { hasData, hintSeen, dismissHint, isOnboarded, markOnboarded, needsOnboarding, onboardKey, ONBOARDING_MAX_AGE, STARTER_ITEMS } from '../web/src/lib/hints';
import { moveAisle, numberAisles, readAisleNames, writeAisleName } from '../web/src/lib/aisles';

const NOW = 1_800_000_000_000;
const fresh = { done: false, lists: [{ openCount: 0, memberCount: 1 }], recipes: 0, createdAt: NOW - 1000, now: NOW };

describe('Einstieg: nur für neue, leere Konten', () => {
  it('neues Konto ohne Daten bekommt den Einstieg', () => expect(needsOnboarding(fresh)).toBe(true));
  it('kein Konto ohne Merker-Erledigt, mit Rezepten, offenen Artikeln, mehreren Listen oder Mitgliedern', () => {
    expect(needsOnboarding({ ...fresh, done: true })).toBe(false);
    expect(needsOnboarding({ ...fresh, recipes: 3 })).toBe(false);
    expect(needsOnboarding({ ...fresh, lists: [{ openCount: 2 }] })).toBe(false);
    expect(needsOnboarding({ ...fresh, lists: [{ openCount: 0 }, { openCount: 0 }] })).toBe(false);
    expect(needsOnboarding({ ...fresh, lists: [{ openCount: 0, memberCount: 2 }] })).toBe(false);
  });
  it('wartet, bis die Rezeptsammlung geladen ist', () => expect(needsOnboarding({ ...fresh, recipes: null })).toBe(false));
  it('altes leeres Konto: nicht mehr', () => {
    expect(needsOnboarding({ ...fresh, createdAt: NOW - ONBOARDING_MAX_AGE - 1 })).toBe(false);
    expect(needsOnboarding({ ...fresh, createdAt: null })).toBe(true);
  });
  it('erkennt Daten (dann wird der Merker still gesetzt)', () => {
    expect(hasData({ lists: [{ openCount: 1 }], recipes: 0 })).toBe(true);
    expect(hasData({ lists: [{ openCount: 0 }], recipes: 2 })).toBe(true);
    expect(hasData({ lists: [{ openCount: 0 }], recipes: 0 })).toBe(false);
  });
  it('Merker pro Konto', () => {
    const store = new Map<string, string>();
    const read = (k: string) => store.get(k) ?? null;
    const write = (k: string, v: string) => { store.set(k, v); return true; };
    expect(isOnboarded('u1', read)).toBe(false);
    markOnboarded('u1', write);
    expect(isOnboarded('u1', read)).toBe(true);
    expect(isOnboarded('u2', read)).toBe(false);
    expect(onboardKey('u1')).toBe('kiepe.onboarded.u1');
  });
  it('fünf Startartikel', () => expect([...STARTER_ITEMS]).toEqual(['Milch', 'Brot', 'Eier', 'Äpfel', 'Butter']));
});

describe('Hinweise beim ersten Mal', () => {
  it('erscheint, bis er geschlossen oder benutzt wurde, dann nie wieder', () => {
    const store = new Map<string, string>();
    const read = (k: string) => store.get(k) ?? null;
    const write = (k: string, v: string) => { store.set(k, v); return true; };
    expect(hintSeen('shop.strike', read)).toBe(false);
    dismissHint('shop.strike', write);
    expect(store.get('kiepe.hint.shop.strike')).toBe('1');
    expect(hintSeen('shop.strike', read)).toBe(true);
    // aus dem Speicher allein (neuer Start der App)
    expect(hintSeen('list.longpress', (k) => (k === 'kiepe.hint.list.longpress' ? '1' : null))).toBe(true);
    expect(hintSeen('today.omni', read)).toBe(false);
  });
});

describe('Gänge im Einkaufsmodus', () => {
  it('Nummern laufen fortlaufend, ohne Lücke', () => {
    expect(numberAisles([{ id: 'dairy' }, { id: 'frozen' }, { id: 'other' }]).map((g) => g.n)).toEqual([1, 2, 3]);
    expect(numberAisles([])).toEqual([]);
  });
  it('verschiebt relativ zu den sichtbaren Gängen', () => {
    const order = ['fruit_veg', 'bread', 'dairy', 'frozen', 'other'];
    expect(moveAisle(order, ['fruit_veg', 'dairy', 'frozen'], 'dairy', 'up')).toEqual(['dairy', 'fruit_veg', 'bread', 'frozen', 'other']);
    expect(moveAisle(order, ['fruit_veg', 'dairy', 'frozen'], 'fruit_veg', 'down')).toEqual(['bread', 'dairy', 'fruit_veg', 'frozen', 'other']);
    expect(moveAisle(order, ['fruit_veg', 'dairy'], 'fruit_veg', 'up')).toBeNull();
    expect(moveAisle(order, ['fruit_veg', 'dairy'], 'dairy', 'down')).toBeNull();
    expect(moveAisle(order, ['dairy'], 'x', 'up')).toBeNull();
  });
  it('eigene Gangnamen pro Laden, leer = Standard', () => {
    const store = new Map<string, string>();
    const io = { read: (k: string) => store.get(k) ?? null, write: (k: string, v: string) => { store.set(k, v); return true; } };
    expect(readAisleNames('s1', io.read)).toEqual({});
    expect(writeAisleName('s1', 'dairy', '  Kühlregal ', io)).toEqual({ dairy: 'Kühlregal' });
    expect(readAisleNames('s2', io.read)).toEqual({});
    expect(writeAisleName('s1', 'dairy', '', io)).toEqual({});
    store.set('kiepe.aisleNames.bad', '{kaputt');
    expect(readAisleNames('bad', io.read)).toEqual({});
  });
});
