import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';

// Baut den Service Worker aus web/sw.template.js mit Platzhaltern und falschen Browser-APIs
// nach, um den Installations- und Aktivierungspfad zu testen.
function loadSw(shell: string[], failing: string[] = []) {
  const src = readFileSync('web/sw.template.js', 'utf8')
    .replace('__VERSION__', 'test1')
    .replace('__ASSETS__', JSON.stringify(shell));
  const handlers: Record<string, (e: never) => void> = {};
  const added: string[] = [];
  const deleted: string[] = [];
  const skipWaiting = vi.fn(() => Promise.resolve());
  const claim = vi.fn(() => Promise.resolve());
  const cache = {
    add: vi.fn((p: string) => { added.push(p); return failing.includes(p) ? Promise.reject(new Error('404')) : Promise.resolve(); }),
    addAll: vi.fn(() => Promise.resolve()),
  };
  const cachesMock = {
    open: vi.fn(() => Promise.resolve(cache)),
    keys: vi.fn(() => Promise.resolve(['kiepe-alt', 'kiepe-test1', 'kiepe-api'])),
    delete: vi.fn((k: string) => { deleted.push(k); return Promise.resolve(true); }),
    match: vi.fn(() => Promise.resolve(undefined)),
  };
  const self = {
    addEventListener: (type: string, cb: (e: never) => void) => { handlers[type] = cb; },
    skipWaiting,
    clients: { claim },
    location: new URL('https://kiepe.example/'),
  };
  const fn = new Function('self', 'caches', 'fetch', 'Response', 'URL', 'location', src);
  fn(self, cachesMock, () => Promise.reject(new Error('offline')), Response, URL, self.location);
  return { handlers, added, deleted, skipWaiting, claim, cachesMock, cache };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

describe('Service Worker (sw.template.js)', () => {
  it('installiert die App-Shell und wartet nicht mehr atomar auf alle Assets', async () => {
    // Ein kaputtes Asset (z. B. kurz offline) darf das Update nicht mehr stoppen.
    const sw = loadSw(['/index.html', '/assets/app.js', '/assets/bad.js'], ['/assets/bad.js']);
    let done: Promise<unknown> = Promise.resolve();
    sw.handlers.install({ waitUntil: (p: Promise<unknown>) => { done = p; } } as never);
    await done;
    expect(sw.cache.add).toHaveBeenCalledTimes(3);
    expect(sw.added).toEqual(['/index.html', '/assets/app.js', '/assets/bad.js']);
    expect(sw.skipWaiting).toHaveBeenCalledTimes(1); // trotz des Fehlers
  });

  it('aktiviert sofort, löscht nur alte Kiepe-Caches und übernimmt die Clients', async () => {
    const sw = loadSw(['/index.html']);
    let done: Promise<unknown> = Promise.resolve();
    sw.handlers.activate({ waitUntil: (p: Promise<unknown>) => { done = p; } } as never);
    await done;
    expect(sw.deleted).toEqual(['kiepe-alt']); // aktuelle Version und API-Cache bleiben
    expect(sw.claim).toHaveBeenCalledTimes(1);
  });

  it('nutzt kein atomares addAll mehr (Regressionsschutz)', () => {
    expect(readFileSync('web/sw.template.js', 'utf8')).not.toContain('addAll');
  });
});

