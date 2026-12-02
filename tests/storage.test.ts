import { describe, it, expect, afterEach } from 'vitest';
import { safeGet, safeJson, safeRemove, safeSet } from '../web/src/lib/storage';

/** Speicher wie im privaten Modus von Safari: Schreiben wirft (ganz oder ab einer kleinen Grenze). */
function fakeStorage(limit: number) {
  const data = new Map<string, string>();
  const size = () => [...data.values()].reduce((n, v) => n + v.length, 0);
  return {
    data,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => {
      const before = data.get(k)?.length ?? 0;
      if (size() - before + v.length > limit) { const e = new Error('QuotaExceededError'); e.name = 'QuotaExceededError'; throw e; }
      data.set(k, v);
    },
    removeItem: (k: string) => { data.delete(k); },
  };
}

const g = globalThis as any;
afterEach(() => { delete g.localStorage; });

describe('sicherer Zwischenspeicher', () => {
  it('wirft nie, auch wenn localStorage gesperrt ist', () => {
    g.localStorage = { getItem: () => { throw new Error('SecurityError'); }, setItem: () => { throw new Error('SecurityError'); }, removeItem: () => { throw new Error('SecurityError'); } };
    expect(safeSet('kiepe.me', '{}')).toBe(false);
    expect(safeGet('kiepe.me')).toBeNull();
    expect(safeJson('kiepe.lists', [])).toEqual([]);
    expect(() => safeRemove('kiepe.me')).not.toThrow();
  });

  it('opfert große Zwischenspeicher, damit Wichtiges Platz hat', () => {
    const s = fakeStorage(50);
    g.localStorage = s;
    expect(safeSet('kiepe.details', 'x'.repeat(45))).toBe(true);
    expect(safeSet('kiepe.me', '{"id":"nikita"}')).toBe(true);
    expect(s.data.has('kiepe.details')).toBe(false);
    expect(safeGet('kiepe.me')).toBe('{"id":"nikita"}');
    // passt gar nicht: kein Fehler, nur false
    expect(safeSet('kiepe.details', 'x'.repeat(500))).toBe(false);
  });

  it('liest kaputtes JSON als Standardwert', () => {
    g.localStorage = fakeStorage(1000);
    safeSet('kiepe.lists', '{kaputt');
    expect(safeJson('kiepe.lists', [])).toEqual([]);
  });
});
