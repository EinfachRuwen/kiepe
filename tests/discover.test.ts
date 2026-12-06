import { describe, it, expect } from 'vitest';
import {
  DEFAULT_STATE, anyFilter, applyFilters, baseFilter, categoriesOf, matchesQuery, norm, normLink, pruneFeeds, sheetFilterCount, sortItems, toggleFeed,
  type DItem, type Ctx,
} from '../web/src/recipes/discover-core';

const DAY = 864e5;
const NOW = Date.UTC(2026, 11, 6, 12);
const mk = (title: string, o: Partial<DItem> = {}): DItem => ({ title, link: `https://blog.example/${encodeURIComponent(title)}`, image: 'https://x/y.jpg', date: NOW - DAY, feed: 'Blog A', feedId: 'a', ...o });
const ctx = (o: Partial<Ctx> = {}): Ctx => ({ now: NOW, saved: new Set(), dismissed: new Set(), since: NOW - 2 * DAY, ...o });
const items = [
  mk('Linsensuppe mit Möhren', { date: NOW - 3 * DAY }),
  mk('Schokoladen-Cookies', { feed: 'Blog B', feedId: 'b', date: NOW - 10 * DAY }),
  mk('Pasta mit Erdnuss-Soße', { feed: 'Blog B', feedId: 'b', image: null, date: NOW - 40 * DAY }),
  mk('Ohne Datum Salat', { date: 0 }),
];

describe('Entdecken: Suche', () => {
  it('ignoriert Groß-/Kleinschreibung und Umlaute', () => {
    expect(norm('Käse Süß Straße')).toBe('kaese suess strasse');
    expect(matchesQuery(items[0], 'MOEHREN')).toBe(true);
    expect(matchesQuery(items[0], 'möhren linsen')).toBe(true);
    expect(matchesQuery(items[0], 'linsen kuchen')).toBe(false);
  });
  it('sucht auch im Blognamen', () => { expect(matchesQuery(items[1], 'blog b')).toBe(true); });
  it('leere Suche zeigt alles', () => { expect(applyFilters(items, DEFAULT_STATE, ctx())).toHaveLength(4); });
});

describe('Entdecken: Filter', () => {
  it('Blogs: mehrere gleichzeitig, leer = alle', () => {
    expect(applyFilters(items, { ...DEFAULT_STATE, feeds: ['b'] }, ctx()).map((i) => i.title)).toEqual(['Schokoladen-Cookies', 'Pasta mit Erdnuss-Soße']);
    expect(applyFilters(items, { ...DEFAULT_STATE, feeds: ['a', 'b'] }, ctx())).toHaveLength(4);
    expect(toggleFeed(['a'], 'b')).toEqual(['a', 'b']);
    expect(toggleFeed(['a', 'b'], 'a')).toEqual(['b']);
    expect(pruneFeeds(['a', 'x'], ['a', 'b'])).toEqual(['a']);
  });
  it('Zeitraum: Beiträge ohne Datum zählen nicht als neu', () => {
    expect(applyFilters(items, { ...DEFAULT_STATE, range: '7' }, ctx()).map((i) => i.title)).toEqual(['Linsensuppe mit Möhren']);
    expect(applyFilters(items, { ...DEFAULT_STATE, range: '30' }, ctx())).toHaveLength(2);
  });
  it('nur mit Foto', () => { expect(applyFilters(items, { ...DEFAULT_STATE, imageOnly: true }, ctx())).toHaveLength(3); });
  it('Gruppen nach Titelwörtern', () => {
    expect(categoriesOf('Linsensuppe mit Möhren')).toContain('soup');
    expect(categoriesOf('Cremige Reispfanne')).not.toContain('bake');
    expect(categoriesOf('Schoko-Cookies')).toContain('bake');
    expect(applyFilters(items, { ...DEFAULT_STATE, cat: 'soup' }, ctx()).map((i) => i.title)).toEqual(['Linsensuppe mit Möhren']);
  });
  it('Wörter ausblenden (nur Titel)', () => {
    const r = applyFilters(items, { ...DEFAULT_STATE, hideWords: 'erdnuss, Fleisch' }, ctx());
    expect(r.map((i) => i.title)).not.toContain('Pasta mit Erdnuss-Soße');
    expect(r).toHaveLength(3);
  });
  it('Neu seit letztem Besuch', () => {
    const c = ctx({ since: NOW - 5 * DAY });
    expect(applyFilters(items, { ...DEFAULT_STATE, onlyNew: true }, c).map((i) => i.title)).toEqual(['Linsensuppe mit Möhren']);
  });
  it('schon gespeicherte und ausgeblendete', () => {
    const c = ctx({ saved: new Set([normLink(items[0].link)]), dismissed: new Set([normLink(items[1].link)]) });
    expect(applyFilters(items, { ...DEFAULT_STATE, hideSaved: true }, c).map((i) => i.title)).not.toContain('Linsensuppe mit Möhren');
    expect(applyFilters(items, DEFAULT_STATE, c).map((i) => i.title)).not.toContain('Schokoladen-Cookies');
    expect(applyFilters(items, DEFAULT_STATE, { ...c, showDismissed: true })).toHaveLength(4);
  });
  it('Zahlen an den Knöpfen: baseFilter lässt Blog und Gruppe offen', () => {
    expect(baseFilter(items, { ...DEFAULT_STATE, feeds: ['a'], cat: 'soup', q: 'pasta' }, ctx()).map((i) => i.title)).toEqual(['Pasta mit Erdnuss-Soße']);
  });
  it('zählt gesetzte Filter und erkennt Zurücksetzen', () => {
    expect(anyFilter(DEFAULT_STATE)).toBe(false);
    expect(sheetFilterCount({ ...DEFAULT_STATE, range: '7', imageOnly: true, sort: 'title' })).toBe(3);
    expect(anyFilter({ ...DEFAULT_STATE, q: ' x ' })).toBe(true);
    expect(anyFilter({ ...DEFAULT_STATE, q: '   ' })).toBe(false);
  });
});

describe('Entdecken: Sortierung und Adressen', () => {
  it('sortiert neu, alt, Titel, Blog; ohne Datum immer am Ende (neu) bzw. Ende (alt)', () => {
    expect(sortItems(items, 'new').map((i) => i.title)[3]).toBe('Ohne Datum Salat');
    expect(sortItems(items, 'old').map((i) => i.title)[0]).toBe('Pasta mit Erdnuss-Soße');
    expect(sortItems(items, 'old').map((i) => i.title)[3]).toBe('Ohne Datum Salat');
    expect(sortItems(items, 'title')[0].title).toBe('Linsensuppe mit Möhren');
    expect(sortItems(items, 'blog')[3].feed).toBe('Blog B');
  });
  it('vergleicht Adressen ohne Tracking, www und Schrägstrich', () => {
    expect(normLink('https://www.Blog.de/rezept/?utm_source=x#top')).toBe(normLink('http://blog.de/rezept'));
    expect(normLink('https://blog.de/a?id=1')).not.toBe(normLink('https://blog.de/a?id=2'));
  });
});
