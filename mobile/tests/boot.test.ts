// Start der App: sofort da, auch ohne Netz, und der Abgleich holt den Rest nach. Echte Netzschicht, nur fetch ist nachgestellt.
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { vault } from './fakes/expo';

const me = { id: 'u', name: 'Ada', lang: 'de', theme: 'system' };
type Reply = (path: string) => Promise<Response> | Response;
let reply: Reply;
const json = (d: unknown, status = 200) => new Response(JSON.stringify(d), { status });
const server: Reply = (p) => json(p === '/api/me' ? { user: { ...me, name: 'Ada neu' }, csrf: '' } : p === '/api/lists' ? { lists: [{ id: 'neu' }] } : p === '/api/instance' ? { accent: 'moss' } : p === '/api/learned' ? { terms: [] } : { invitations: [] });
const start = async (signedIn = true) => {
  vi.resetModules();
  if (signedIn) {
    vault.set('kiepe.session', JSON.stringify({ url: 'https://k.example', access: 'a', refresh: 'r', expiresAt: Date.now() + 9e6, scopes: ['app'], loginId: 'l' }));
    localStorage.setItem('kiepe.me', JSON.stringify(me)); localStorage.setItem('kiepe.lists', JSON.stringify([{ id: 'alt' }]));
  }
  return import('@web/store');
};
beforeEach(() => { vault.clear(); localStorage.clear(); vi.stubGlobal('fetch', async (url: string) => reply(url.replace('https://k.example', ''))); });
afterEach(() => { vi.useRealTimers(); });

test('zeigt den letzten Stand sofort, ohne auf den Server zu warten', async () => {
  reply = () => new Promise(() => undefined);
  const s = await start(); vi.useFakeTimers(); void s.boot({ instant: true });
  expect(s.getState()).toMatchObject({ ready: true, me: { name: 'Ada' }, lists: [{ id: 'alt' }] });
});
test('versucht es von selbst weiter, bis die Kiepe wieder antwortet', async () => {
  reply = () => { throw new TypeError('Network request failed'); };
  const s = await start(); vi.useFakeTimers(); const p = s.boot({ instant: true });
  await vi.advanceTimersByTimeAsync(12_000);
  expect(s.getState()).toMatchObject({ ready: true, me: { name: 'Ada' }, lists: [{ id: 'alt' }] });
  reply = server;
  await vi.advanceTimersByTimeAsync(20_000); await p;
  expect(s.getState()).toMatchObject({ me: { name: 'Ada neu' }, lists: [{ id: 'neu' }], instance: { accent: 'moss' } });
  expect(JSON.parse(localStorage.getItem('kiepe.me')!).name).toBe('Ada neu');
});
test('eine Änderung am Konto übersteht den Neustart ohne Netz', async () => {
  reply = server;
  let s = await start(); await s.boot({ instant: true });
  localStorage.setItem('kiepe.me', JSON.stringify({ ...me, lang: 'en' })); // so speichern die Einstellungen
  reply = () => { throw new TypeError('Network request failed'); };
  vi.resetModules(); s = await import('@web/store'); vi.useFakeTimers(); void s.boot({ instant: true });
  await vi.advanceTimersByTimeAsync(12_000);
  expect(s.getState().me?.lang).toBe('en');
});
test('ohne Anmeldung oder nach Entzug geht es zur Anmeldung', async () => {
  reply = () => json({ error: 'unauthorized' }, 401);
  let s = await start(false); await s.boot({ instant: true });
  expect(s.getState()).toMatchObject({ ready: true, me: null });
  s = await start(); reply = (p) => (p.endsWith('/token') ? json({ error: 'invalid_grant' }, 400) : json({ error: 'unauthorized' }, 401));
  await s.boot({ instant: true });
  expect(s.getState().me).toBeNull(); expect(localStorage.getItem('kiepe.me')).toBeNull();
});
test('wer sich abmeldet, während der Abgleich noch läuft, bleibt abgemeldet', async () => {
  let answer: () => void = () => undefined;
  reply = (p) => (p === '/api/me' ? new Promise<Response>((r) => { answer = () => r(server(p) as Response); }) : server(p));
  const s = await start(); const p = s.boot({ instant: true });
  await vi.waitFor(() => { expect(s.getState().instance).toEqual({ accent: 'moss' }); });
  await new Promise((r) => setTimeout(r, 20));
  s.setState({ me: null }); localStorage.removeItem('kiepe.me');
  answer(); await p;
  expect(s.getState().me).toBeNull(); expect(localStorage.getItem('kiepe.me')).toBeNull();
});
