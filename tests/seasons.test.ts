import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { hasSeason, inSeason, seasonIds, seasonName, seasonalNow } from '../shared/seasons';
import { SEASON_TEXT } from '../shared/seasons.generated';

describe('Saisonkalender', () => {
  it('kennt Saison und Nicht-Saison', () => {
    expect(inSeason('pumpkin-hokkaido', 10)).toBe(true);
    expect(inSeason('pumpkin-hokkaido', 3)).toBe(false);
    expect(inSeason('asparagus-white', 5)).toBe(true);
    expect(inSeason('asparagus-white', 9)).toBe(false);
    expect(inSeason('strawberry', 6)).toBe(true);
    expect(inSeason('strawberry', 12)).toBe(false);
  });
  it('Bereiche über den Jahreswechsel und mehrere Bereiche', () => {
    for (const m of [10, 11, 12, 1, 2]) expect(inSeason('kale', m)).toBe(true);
    for (const m of [3, 4, 5, 6, 7, 8, 9]) expect(inSeason('kale', m)).toBe(false);
    expect(inSeason('spinach', 4)).toBe(true);
    expect(inSeason('spinach', 7)).toBe(false);
    expect(inSeason('spinach', 10)).toBe(true);
  });
  it('unbekannte Zutaten haben keine Saison', () => {
    expect(inSeason('salt', 6)).toBe(false);
    expect(inSeason(null, 6)).toBe(false);
    expect(hasSeason('salt')).toBe(false);
    expect(hasSeason('kale')).toBe(true);
  });
  it('seasonalNow liefert nur Zutaten der Saison', () => {
    const dec = seasonalNow(12);
    expect(dec).toContain('kale');
    expect(dec).toContain('brussels-sprouts');
    expect(dec).not.toContain('strawberry');
    expect(seasonName('brussels-sprouts')).toBe('Rosenkohl');
  });
  it('data/seasons.txt: alle IDs gibt es als Zutatenbild, Monate stimmen, eingebaute Daten sind aktuell', () => {
    const ids = new Set<string>();
    for (const f of readdirSync('data/ingredients')) for (const l of readFileSync(`data/ingredients/${f}`, 'utf8').split('\n')) if (l && !/^[#@]/.test(l)) ids.add(l.split('|')[0]);
    const lines = readFileSync('data/seasons.txt', 'utf8').split('\n').filter((l) => l.trim() && !l.startsWith('#'));
    expect(lines.length).toBeGreaterThanOrEqual(140);
    const seen = new Set<string>();
    for (const l of lines) {
      const [id, spec] = l.split('|');
      expect(ids.has(id), `Unbekannte ID ${id}`).toBe(true);
      expect(seen.has(id), `Doppelt: ${id}`).toBe(false);
      seen.add(id);
      expect(spec, id).toMatch(/^\d{1,2}(-\d{1,2})?(,\d{1,2}(-\d{1,2})?)*$/);
      for (const n of spec.match(/\d+/g)!) expect(+n >= 1 && +n <= 12, `${id}: ${n}`).toBe(true);
    }
    expect(SEASON_TEXT).toBe(lines.join('\n'));
    expect(seasonIds().length).toBe(lines.length);
  });
});
