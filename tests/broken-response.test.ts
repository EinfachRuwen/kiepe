import { afterEach, describe, expect, it, vi } from 'vitest';

const store = new Map<string, string>();
vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) });
const reply = (body: string) => vi.stubGlobal('fetch', async () => new Response(body, { status: 200, headers: { 'content-type': 'application/json' } }));
afterEach(() => { store.clear(); vi.resetModules(); });

describe('Abgebrochene Antworten', () => {
  it('gelten beim Laden als Fehler, nie als leerer Stand', async () => {
    const { get, getIfChanged, post } = await import('../web/src/api');
    for (const b of ['', '{"recipes":[{"id"', '<!doctype html>']) {
      reply(b);
      await expect(get('/api/recipes')).rejects.toThrow();
      await expect(getIfChanged('/api/today')).rejects.toThrow();
      expect(await post('/api/x')).toEqual({}); // Änderung ist angekommen, nicht noch einmal senden
    }
    reply('{"recipes":[]}');
    expect(await get('/api/recipes')).toEqual({ recipes: [] });
  });
  it('eine kaputt gespeicherte Bibliothek wird verworfen, eine ganze bleibt', async () => {
    store.set('kiepe.recipes', '{}');
    expect((await import('../web/src/recipes/data')).getLibrary()).toBeNull();
    vi.resetModules();
    const l = { cookbooks: [], recipes: [], folders: [], tagColors: [] }; store.set('kiepe.recipes', JSON.stringify(l));
    expect((await import('../web/src/recipes/data')).getLibrary()).toEqual(l);
  });
});
