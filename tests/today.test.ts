import { describe, it, expect } from 'vitest';
import { buildToday, relativeDay, todayText } from '../shared/today';

const T = '2026-12-01'; // Dienstag

describe('Notiz auf „Heute“', () => {
  it('relative Tage', () => {
    expect(relativeDay('2026-12-01', T)).toBe('heute');
    expect(relativeDay('2026-12-02', T)).toBe('morgen');
    expect(relativeDay('2026-12-03', T)).toBe('Donnerstag');
    expect(relativeDay('2026-12-12', T)).toBe('am 12. Dezember');
    expect(relativeDay('2026-12-03', T, 'en')).toBe('on Thursday');
  });
  it('baut das Beispiel aus dem Konzept, wichtigstes zuerst, höchstens drei Sätze', () => {
    const s = buildToday({ today: T, list: { id: 'l1', name: 'Wocheneinkauf', open: 8 }, shopper: { name: 'Lea' }, repurchase: ['Milch', 'Eier'], upcoming: [{ day: '2026-12-03', title: 'Linsen-Bolognese', recipeId: 'r1' }] });
    expect(todayText(s)).toBe('Lea ist gerade im Laden. Auf der Liste „Wocheneinkauf“ stehen 8 Artikel. Milch und Eier sind bald wieder nötig.');
    expect(s[1].find((p) => p.text === 'Wocheneinkauf')?.link).toEqual({ kind: 'list', id: 'l1' });
    expect(s[2][0].link).toEqual({ kind: 'add', value: 'Milch' });
  });
  it('Einzahl, Aufzählung mit drei, nächstes Gericht, leere Liste', () => {
    expect(todayText(buildToday({ today: T, list: { id: 'l', name: 'Einkauf', open: 1 } }))).toBe('Auf der Liste „Einkauf“ steht 1 Artikel.');
    expect(todayText(buildToday({ today: T, repurchase: ['Milch', 'Eier', 'Butter'] }))).toBe('Milch, Eier und Butter sind bald wieder nötig.');
    expect(todayText(buildToday({ today: T, repurchase: ['Milch'] }))).toBe('Milch ist bald wieder nötig.');
    expect(todayText(buildToday({ today: T, upcoming: [{ day: T, title: 'Heute-Gericht' }, { day: '2026-12-03', title: 'Linsen-Bolognese', recipeId: 'r' }] }))).toBe('Donnerstag gibt es Linsen-Bolognese.');
    expect(todayText(buildToday({ today: T, list: { id: 'l', name: 'Einkauf', open: 0 } }))).toBe('Auf der Liste „Einkauf“ fehlt gerade nichts.');
  });
  it('Vorbereitung hat Vorrang vor Liste und ersetzt den Hinweis aufs selbe Gericht', () => {
    const s = buildToday({ today: T, list: { id: 'l', name: 'Einkauf', open: 3 }, prep: { day: '2026-12-02', title: 'Linsen-Bolognese', step: 'Linsen über Nacht einweichen.', recipeId: 'r' }, upcoming: [{ day: '2026-12-02', title: 'Linsen-Bolognese', recipeId: 'r' }] });
    expect(todayText(s)).toBe('Für morgen: Linsen-Bolognese braucht Vorlauf, Linsen über Nacht einweichen. Auf der Liste „Einkauf“ stehen 3 Artikel.');
  });
  it('selbst im Laden, ohne alles, englisch', () => {
    expect(todayText(buildToday({ today: T, selfShopping: { inBasket: 5, total: 8 } }))).toBe('Du bist im Laden, 5 von 8 im Korb.');
    expect(todayText(buildToday({ today: T }))).toBe('Für diese Woche ist noch nichts geplant. Woche planen');
    expect(todayText(buildToday({ today: T, lang: 'en', list: { id: 'l', name: 'Groceries', open: 2 }, upcoming: [{ day: '2026-12-03', title: 'Lentil bolognese' }] }))).toBe("There are 2 items on “Groceries”. Thursday it's Lentil bolognese.");
  });
});
