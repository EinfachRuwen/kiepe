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
    put: vi.fn((p: string) => { added.push(p); return Promise.resolve(); }),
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
  // Netz: fehlende Dateien liefert Cloudflare als Startseite (HTML) aus, „failing“ ist offline
  const net = (r: string | Request) => { const p = typeof r === 'string' ? r : new URL(r.url).pathname; return failing.includes(p) ? Promise.reject(new Error('offline'))
    : Promise.resolve(new Response('x', { headers: { 'content-type': p.endsWith('.html') || p.includes('missing') ? 'text/html' : 'text/javascript' } })); };
  fn(self, cachesMock, net, Response, URL, self.location);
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
    expect(sw.added).toEqual(['/index.html', '/assets/app.js']);
    expect(sw.skipWaiting).toHaveBeenCalledTimes(1); // trotz des Fehlers
  });

  it('speichert nie die Startseite (HTML) als Skript', async () => {
    // Fehlt eine Datei auf dem Server, liefert Cloudflare index.html aus – das darf nicht als JS im Cache landen
    const sw = loadSw(['/index.html', '/assets/missing-old.js']);
    let done: Promise<unknown> = Promise.resolve();
    sw.handlers.install({ waitUntil: (p: Promise<unknown>) => { done = p; } } as never);
    await done;
    expect(sw.added).toEqual(['/index.html']);
    let res: Promise<Response> | undefined;
    sw.handlers.fetch({ request: new Request('https://kiepe.example/assets/missing-old.js'), respondWith: (p: Promise<Response>) => { res = p; } } as never);
    expect((await res!).status).toBe(404);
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

