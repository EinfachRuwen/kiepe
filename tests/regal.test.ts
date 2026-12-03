import { describe, expect, it, vi, afterEach } from 'vitest';
import { resolveAddPos, resolveIconStyle, resolveListLayout } from '../web/src/lib/prefs';
import { photoLookupName } from '../web/src/lib/itemphoto';
import { Checkoff, CHECKOFF_DELAY } from '../web/src/lib/checkoff';
import { splitSpec } from '../shared/specs';

describe('Geräte-Einstellungen', () => {
  it('Icon-Stil: gespeicherte Wahl bleibt, neue Geräte bekommen Fotos, alte Geräte Frisch', () => {
    expect(resolveIconStyle('klassisch', false)).toBe('klassisch');
    expect(resolveIconStyle('frisch', false)).toBe('frisch');
    expect(resolveIconStyle(null, false)).toBe('fotos');
    expect(resolveIconStyle(null, true)).toBe('frisch');
    expect(resolveIconStyle('quatsch', false)).toBe('fotos');
  });
  it('Ansicht und Eingabeposition', () => {
    expect(resolveListLayout(null)).toBe('raster');
    expect(resolveListLayout('zeilen')).toBe('zeilen');
    expect(resolveAddPos(null, 390)).toBe('bottom');
    expect(resolveAddPos(null, 1280)).toBe('top');
    expect(resolveAddPos('top', 390)).toBe('top');
  });
});

describe('Zutatenfoto', () => {
  it('Stil Fotos sucht über den Katalognamen, auch für Katalogartikel', () => {
    expect(photoLookupName('fotos', 'auto', { name: 'Milk', catalogId: 'c1', catalogDe: 'Milch' })).toBe('Milch');
    expect(photoLookupName('fotos', 'auto', { name: 'Linsen', catalogId: null })).toBe('Linsen');
  });
  it('andere Stile: einheitlich Icons, Foto nur ohne passendes Icon; Handgewähltes bleibt Icon', () => {
    expect(photoLookupName('frisch', 'auto', { name: 'Milch', catalogId: 'c1', catalogDe: 'Milch', hasIcon: true })).toBeNull();
    expect(photoLookupName('frisch', 'auto', { name: 'Linsen', catalogId: null, hasIcon: true })).toBeNull();
    expect(photoLookupName('frisch', 'auto', { name: 'Tahin', catalogId: null, hasIcon: false })).toBe('Tahin');
    expect(photoLookupName('fotos', 'manual', { name: 'Milch', catalogId: 'c1' })).toBeNull();
    expect(photoLookupName('fotos', 'uncertain', { name: 'Milch', catalogId: null })).toBe('Milch');
  });
});

describe('Federstrich-Frist', () => {
  afterEach(() => vi.useRealTimers());
  it('setzt nach 600 ms', () => {
    vi.useFakeTimers();
    const settled: string[] = [];
    const c = new Checkoff((id) => settled.push(id));
    expect(c.start('a')).toBe(true);
    expect(c.start('a')).toBe(false);
    vi.advanceTimersByTime(CHECKOFF_DELAY - 1);
    expect(settled).toEqual([]);
    expect(c.has('a')).toBe(true);
    vi.advanceTimersByTime(1);
    expect(settled).toEqual(['a']);
    expect(c.has('a')).toBe(false);
  });
  it('zweiter Tipp innerhalb der Frist nimmt zurück, ohne zu setzen', () => {
    vi.useFakeTimers();
    const settled: string[] = [];
    const c = new Checkoff((id) => settled.push(id));
    c.start('a');
    expect(c.cancel('a')).toBe(true);
    expect(c.cancel('a')).toBe(false);
    vi.advanceTimersByTime(2000);
    expect(settled).toEqual([]);
  });
});

describe('Menge und Angabe', () => {
  it('trennt Menge vorne von Angaben', () => {
    expect(splitSpec('2 kg · bio')).toEqual({ qty: '2 kg', rest: ['bio'] });
    expect(splitSpec('bio')).toEqual({ qty: '', rest: ['bio'] });
  });
});
