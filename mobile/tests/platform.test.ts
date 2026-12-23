// Das Herz der App: Anmeldung, stilles Erneuern, Offline-Kopien, Warteschlange und Links von außen.
import { beforeEach, expect, test, vi } from 'vitest';
import { calls, vault } from './fakes/expo';

vi.mock('@web/store', () => ({ setState: () => undefined, afterLogin: async () => undefined, getState: () => ({ me: { id: 'u1' }, instance: {} }), logout: async () => undefined, refreshInstance: async () => undefined }));
vi.mock('expo-device', () => ({ deviceName: 'Testhandy' }));
vi.mock('expo-web-browser', () => ({}));

const URL_ = 'https://kiepe.example';
type Handler = (url: string, init: RequestInit) => Response | Promise<Response>;
let handler: Handler;
const seen: Array<{ method: string; path: string; auth: string }> = [];
const json = (d: unknown, status = 200, headers: Record<string, string> = {}) => new Response(status === 204 || status === 304 ? null : JSON.stringify(d), { status, headers });
const tokens = (n: number, expires = 3600) => ({ access_token: `a${n}`, refresh_token: `r${n}`, expires_in: expires, scope: 'app admin', login_id: 'l1' });

async function load(expires = 3600) {
  vi.resetModules();
  vault.set('kiepe.session', JSON.stringify({ url: URL_, access: 'a1', refresh: 'r1', expiresAt: Date.now() + expires * 1000, scopes: ['app'], loginId: 'l1' }));
  return { api: await import('@/platform/api'), session: await import('@/platform/session') };
}
beforeEach(() => {
  vault.clear(); localStorage.clear(); seen.length = 0; calls.length = 0;
  handler = () => json({ ok: true });
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    seen.push({ method: init.method ?? 'GET', path: url.replace(URL_, ''), auth: (init.headers as Record<string, string>)?.authorization ?? '' });
    return handler(url, init);
  });
});
const down: Handler = () => { throw new TypeError('Network request failed'); };

test('schickt den Zugang mit und merkt sich gelesene Seiten für unterwegs', async () => {
  const { api } = await load();
  handler = () => json({ lists: [1] });
  expect(await api.get('/api/lists')).toEqual({ lists: [1] });
  expect(seen[0].auth).toBe('Bearer a1');
  handler = down;
  vi.useFakeTimers();
  const p = api.get('/api/lists'); await vi.runAllTimersAsync(); vi.useRealTimers();
  expect(await p).toEqual({ lists: [1] });
});
test('Funkloch: Mit Kopie wartet niemand lange, die späte Antwort zählt beim nächsten Mal', async () => {
  const { api } = await load();
  handler = () => json({ lists: ['alt'] });
  await api.get('/api/lists');
  let answer: (r: Response) => void = () => undefined;
  handler = () => new Promise<Response>((r) => { answer = r; });
  vi.useFakeTimers();
  let got: unknown;
  const wait = async (ms: number) => { got = undefined; void api.get('/api/lists').then((v) => { got = v; }); await vi.advanceTimersByTimeAsync(ms); };
  await wait(3900); expect(got).toBeUndefined();
  await vi.advanceTimersByTimeAsync(200); expect(got).toEqual({ lists: ['alt'] });
  await wait(1300); expect(got).toEqual({ lists: ['alt'] }); // Funkloch bekannt: noch kürzer warten
  answer(json({ lists: ['neu'] })); await vi.advanceTimersByTimeAsync(10);
  await wait(1300); expect(got).toEqual({ lists: ['neu'] });
  // Ohne Kopie wird geduldig gewartet
  let first: unknown; void api.get('/api/invitations').then((v) => { first = v; });
  await vi.advanceTimersByTimeAsync(9000); expect(first).toBeUndefined();
  answer(json({ invitations: [] })); await vi.advanceTimersByTimeAsync(10); expect(first).toEqual({ invitations: [] });
  vi.useRealTimers();
});
test('Funkloch: Nach einer eigenen Änderung kommt keine überholte Kopie', async () => {
  const { api } = await load();
  handler = () => json({ lists: ['alt'] });
  await api.get('/api/lists');
  await api.post('/api/lists', { name: 'neu' });
  let answer: (r: Response) => void = () => undefined;
  handler = () => new Promise<Response>((r) => { answer = r; });
  vi.useFakeTimers();
  let got: unknown; void api.get('/api/lists').then((v) => { got = v; });
  await vi.advanceTimersByTimeAsync(9000); expect(got).toBeUndefined();
  answer(json({ lists: ['alt', 'neu'] })); await vi.advanceTimersByTimeAsync(10);
  expect(got).toEqual({ lists: ['alt', 'neu'] });
  void api.get('/api/lists').then((v) => { got = [v]; });
  await vi.advanceTimersByTimeAsync(4100); expect(got).toEqual([{ lists: ['alt', 'neu'] }]); // jetzt wieder aktuell
  vi.useRealTimers();
});
test('legt geheime Antworten nicht auf dem Gerät ab', async () => {
  const { api } = await load();
  handler = () => json({ secret: 1 });
  await api.get('/api/admin/users'); await api.get('/api/tokens'); await api.get('/api/me');
  expect([...Array(localStorage.length)].map((_, i) => localStorage.key(i)).filter((k) => k?.startsWith('kiepe.c:'))).toEqual([]);
});
test('erneuert einen abgelaufenen Zugang nur einmal, auch bei vielen Anfragen gleichzeitig', async () => {
  const { api } = await load(10);
  handler = (url) => (url.endsWith('/token') ? json(tokens(2)) : json({ ok: 1 }));
  await Promise.all([api.get('/api/a'), api.get('/api/b'), api.get('/api/c')]);
  expect(seen.filter((s) => s.path === '/api/oauth/token')).toHaveLength(1);
  expect(seen.filter((s) => s.path !== '/api/oauth/token').every((s) => s.auth === 'Bearer a2')).toBe(true);
  expect(JSON.parse(vault.get('kiepe.session')!).refresh).toBe('r2');
});
test('wiederholt nach 401 mit neuem Zugang', async () => {
  const { api } = await load();
  handler = (url, init) => (url.endsWith('/token') ? json(tokens(2)) : (init.headers as Record<string, string>).authorization === 'Bearer a2' ? json({ ok: 1 }) : json({ error: 'unauthorized' }, 401));
  expect(await api.get('/api/me')).toEqual({ ok: 1 });
});
test('nur eine klare Absage meldet ab, ein Funkloch nicht', async () => {
  const a = await load(10);
  handler = down;
  await expect(a.session.accessToken()).rejects.toThrow();
  expect(a.session.getSession()).not.toBeNull();
  handler = () => json({ error: 'temporarily' }, 503);
  await expect(a.session.accessToken()).rejects.toThrow();
  expect(a.session.getSession()).not.toBeNull();
  const lost = vi.fn(); a.session.onSessionLost(lost);
  handler = () => json({ error: 'invalid_grant' }, 400);
  expect(await a.session.accessToken()).toBeNull();
  expect(a.session.getSession()).toBeNull();
  expect(lost).toHaveBeenCalledOnce();
});
test('neu verbinden gibt die alte Anmeldung zurück', async () => {
  const { session } = await load();
  const bodies: string[] = [];
  handler = (url, init) => { bodies.push(`${url.replace(URL_, '')} ${init.body}`); return url.endsWith('/token') ? json(tokens(9)) : json({}); };
  await session.signIn(URL_, { grant: 'connect', code: 'c' }, { name: 'x', platform: 'ios' });
  expect(session.getSession()?.scopes).toEqual(['app', 'admin']);
  expect(bodies.find((b) => b.startsWith('/api/oauth/revoke'))).toContain('"r1"');
});
test('stellt Änderungen ohne Netz an und sendet sie der Reihe nach', async () => {
  const { api } = await load();
  handler = down;
  await api.post('/api/lists/1/items', { n: 1 }, true);
  await api.patch('/api/items/1', { n: 2 }, true);
  await api.del('/api/items/2', true);
  expect(api.queued().map((q) => q.method)).toEqual(['POST', 'PATCH', 'DELETE']);
  handler = () => json({}, 500);
  expect(await api.flushQueue()).toBe(0);
  expect(api.queued()).toHaveLength(3);
  seen.length = 0; handler = () => json({});
  expect(await api.flushQueue()).toBe(3);
  expect(seen.map((s) => `${s.method} ${s.path}`)).toEqual(['POST /api/lists/1/items', 'PATCH /api/items/1', 'DELETE /api/items/2']);
  expect(api.queued()).toEqual([]);
});
test('Warteschlange überlebt den Neustart der App', async () => {
  const a = await load(); handler = down;
  await a.api.post('/api/x', { a: 1 }, true);
  const b = await load();
  expect(b.api.queued()).toHaveLength(1);
});
test('eine abgelehnte Änderung blockiert die nächsten nicht', async () => {
  const { api } = await load(); handler = down;
  await api.post('/api/kaputt', {}, true); await api.post('/api/gut', {}, true); await api.flushQueue();
  handler = (url) => (url.endsWith('kaputt') ? json({ error: 'bad' }, 400) : json({}));
  expect(await api.flushQueue()).toBe(2);
  expect(api.queued()).toEqual([]);
});
test('Neues überholt Wartendes nicht, auch wenn gerade gesendet wird', async () => {
  const { api } = await load(); handler = down;
  await api.post('/api/1', {}, true); await api.post('/api/2', {}, true); await api.flushQueue();
  seen.length = 0;
  handler = async () => { await new Promise((r) => setTimeout(r, 5)); return json({}); };
  const run = api.flushQueue();
  await api.post('/api/3', {}, true);
  expect(await Promise.all([run, api.flushQueue()])).toEqual([3, 3]);
  expect(seen.map((s) => s.path)).toEqual(['/api/1', '/api/2', '/api/3']);
});
test('getIfChanged versteht 304', async () => {
  const { api } = await load();
  handler = () => json({ a: 1 }, 200, { etag: '"x"' });
  expect(await api.getIfChanged('/api/l')).toEqual({ changed: true, data: { a: 1 }, etag: '"x"' });
  handler = () => json(null, 304);
  expect(await api.getIfChanged('/api/l', '"x"')).toEqual({ changed: false });
});
test('Links von außen landen nur auf eigenen Seiten', async () => {
  await load();
  const { toPath, go } = await import('@/features/nav');
  expect(toPath(`${URL_}/recipes/5`)).toBe('/recipes/5');
  expect(toPath(URL_)).toBe('/');
  expect(toPath('kiepe://lists/1/shop')).toBe('/lists/1/shop');
  expect(toPath('kiepe:///plan')).toBe('/plan');
  expect(toPath('https://boese.example/recipes/5')).toBeNull();
  expect(toPath(`${URL_}.boese.example/x`)).toBeNull();
  expect(toPath('//boese.example')).toBeNull();
  go('/lists/abc');
  expect(calls).toEqual([['navigate', '/lists']]);
  expect(localStorage.getItem('kiepe.lastList')).toBe('abc');
});
test('Adressen und QR-Codes', async () => {
  await load();
  const { normalizeUrl, parseConnect, checkServer } = await import('@/features/login');
  expect(normalizeUrl(' kiepe.example/lists ')).toBe('https://kiepe.example');
  expect(normalizeUrl('192.168.1.5:8787')).toBe('http://192.168.1.5:8787');
  expect(normalizeUrl('http://nas.local/')).toBe('http://nas.local');
  expect(() => normalizeUrl('')).toThrow();
  expect(parseConnect('kiepe://connect?url=https%3A%2F%2Fkiepe.example&code=abc')).toEqual({ url: URL_, code: 'abc' });
  expect(parseConnect('https://boese.example/connect?url=x&code=y')).toBeNull();
  expect(parseConnect('kiepe://connect?url=javascript%3Aalert(1)&code=y')).toBeNull();
  handler = () => json({ name: 'Zuhause', version: '1.1.0' });
  await expect(checkServer(URL_)).rejects.toThrow(/zu alt|too old/);
  handler = () => json({ name: 'Zuhause', version: '1.2.0', appLogin: 1 });
  expect(await checkServer(URL_)).toEqual({ name: 'Zuhause' });
});
test('Rücksprung aus dem Browser zählt nur mit passendem state und nur einmal', async () => {
  await load();
  const { completeLogin } = await import('@/features/login');
  handler = (url) => (url.endsWith('/token') ? json(tokens(5)) : json({}));
  const pend = () => localStorage.setItem('kiepe.oauth', JSON.stringify({ url: URL_, verifier: 'v', state: 's1' }));
  pend();
  expect(await completeLogin('kiepe://oauth?code=c1&state=falsch')).toBe(false);
  expect(await completeLogin('kiepe://oauth?code=c1&state=s1')).toBe(true);
  expect(await completeLogin('kiepe://oauth?code=c1&state=s1')).toBe(false);
  pend();
  expect(await completeLogin('kiepe://oauth?error=access_denied&state=s1')).toBe(false);
  expect(seen.filter((s) => s.path === '/api/oauth/token')).toHaveLength(1);
});
