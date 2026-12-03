import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createEnv, hasSqlite } from '../support/d1';
import { migrate } from '../../worker/schema';
import { sha256 } from '../../worker/util';
import { parseManifest, settleDeliveries, signPayload, checkExtensionAccess, invalidateSubscribers } from '../../worker/extensions';
import { fillTemplate, mondayOf } from '../../shared/extensions';
import { invalidateSettings } from '../../worker/db';
import worker from '../../worker/index';

const ctx = { waitUntil: () => undefined, passThroughOnException: () => undefined } as any;

const MANIFEST = {
  kiepe: 1,
  id: 'weekly-test',
  name: 'Weekly Test',
  version: '1.0.0',
  icon: '🗓️',
  permissions: ['recipes:read', 'mealplan:read', 'mealplan:write'],
  webhook: { url: 'https://weekly.example/api/kiepe', events: ['mealplan.created', 'mealplan.updated', 'mealplan.deleted'] },
  connect: { url: 'https://weekly.example/kiepe' },
  links: [{ place: 'mealplan', label: 'In Weekly', url: 'https://weekly.example/#{week}' }],
};

describe('Manifest', () => {
  it('nimmt ein gültiges Manifest an', () => {
    const m = parseManifest(JSON.stringify(MANIFEST));
    expect(m.id).toBe('weekly-test');
    expect(m.permissions).toEqual(['recipes:read', 'mealplan:read', 'mealplan:write']);
  });
  it('lehnt Fehler mit verständlicher Meldung ab', () => {
    expect(() => parseManifest('{')).toThrow(/kein gültiges JSON/);
    expect(() => parseManifest({ ...MANIFEST, kiepe: 2 })).toThrow(/kiepe/);
    expect(() => parseManifest({ ...MANIFEST, id: 'Weekly Test' })).toThrow(/id/);
    expect(() => parseManifest({ ...MANIFEST, permissions: ['mealplan:read', 'admin'] })).toThrow(/permissions/);
    expect(() => parseManifest({ ...MANIFEST, permissions: ['recipes:read'] })).toThrow(/mealplan:read/);
    expect(() => parseManifest({ ...MANIFEST, webhook: { url: 'http://weekly.example/x', events: ['ping'] } })).toThrow();
    expect(() => parseManifest({ ...MANIFEST, webhook: { url: 'https://192.168.1.4/x', events: ['mealplan.created'] } })).toThrow(/nicht erreichbar/);
    expect(() => parseManifest({ ...MANIFEST, links: [{ place: 'recipe', label: 'X', url: 'https://x.example/{week}' }] })).toThrow(/\{week\}/);
    expect(() => parseManifest({ ...MANIFEST, links: [{ place: 'recipe', label: 'X', url: 'javascript:alert({recipe.id})' }] })).toThrow(/https/);
  });
  it('füllt Link-Vorlagen URL-kodiert und kennt den Montag', () => {
    expect(fillTemplate('https://x.example/r/{recipe.id}?t={recipe.title}', { 'recipe.id': 'a/b', 'recipe.title': 'Linsen & Reis' })).toBe('https://x.example/r/a%2Fb?t=Linsen%20%26%20Reis');
    expect(mondayOf('2026-12-06')).toBe('2026-11-30');
    expect(mondayOf('2026-11-30')).toBe('2026-11-30');
  });
  it('prüft Rechte pro Pfad und Methode', () => {
    const a = { user: {} as any, via: 'token' as const, scopes: ['read', 'write'], extension: { id: 'e', extId: 'x', permissions: ['mealplan:read', 'mealplan:write', 'recipes:read'] } };
    expect(() => checkExtensionAccess(a, 'GET', '/api/mealplan')).not.toThrow();
    expect(() => checkExtensionAccess(a, 'POST', '/api/mealplan')).not.toThrow();
    expect(() => checkExtensionAccess(a, 'GET', '/api/recipes/search')).not.toThrow();
    expect(() => checkExtensionAccess(a, 'PATCH', '/api/recipes/r1')).toThrow(/recipes:write/);
    expect(() => checkExtensionAccess(a, 'GET', '/api/lists')).toThrow(/lists:read/);
    expect(() => checkExtensionAccess(a, 'POST', '/api/mealplan/to-list')).toThrow(/lists:write/);
    expect(() => checkExtensionAccess(a, 'POST', '/api/mealplan/calendar')).toThrow(/nicht für Erweiterungen/);
    expect(() => checkExtensionAccess(a, 'GET', '/api/me')).toThrow(/profile:read/);
    expect(() => checkExtensionAccess(a, 'GET', '/api/me/export')).toThrow(/nicht für Erweiterungen/);
    expect(() => checkExtensionAccess(a, 'GET', '/api/tokens')).toThrow(/nicht für Erweiterungen/);
    expect(() => checkExtensionAccess(a, 'GET', '/api/extensions/self')).not.toThrow();
  });
});

describe.skipIf(!hasSqlite)('Erweiterungen: Ablauf', () => {
  let env: any;
  let hooks: Array<{ url: string; headers: Headers; body: string }>;
  const realFetch = globalThis.fetch;
  const sess = { cookie: 'kiepe_session=ada-session-token-123456', 'x-csrf-token': 'csrfA', 'content-type': 'application/json' };
  const call = async (path: string, init: RequestInit & { json?: unknown; as?: 'ada' | string | null } = {}) => {
    const headers = new Headers(init.headers);
    if (init.as === 'ada' || init.as === undefined) for (const [k, v] of Object.entries(sess)) headers.set(k, v);
    else if (init.as) headers.set('authorization', `Bearer ${init.as}`);
    let body = init.body;
    if (init.json !== undefined) { headers.set('content-type', 'application/json'); body = JSON.stringify(init.json); }
    const r = await worker.fetch(new Request(`https://kiepe.example${path}`, { ...init, headers, body }), env, ctx);
    await settleDeliveries();
    return { status: r.status, body: (r.headers.get('content-type')?.includes('json') ? await r.json() : await r.text()) as any };
  };

  beforeEach(async () => {
    ({ env } = createEnv());
    await migrate(env.DB);
    invalidateSubscribers();
    invalidateSettings(env);
    await env.DB.prepare("INSERT INTO users (id, email, name, password_hash, role, created_at) VALUES ('u1', 'a@example.org', 'Ada', 'x', 'admin', 0)").run();
    await env.DB.prepare("INSERT INTO sessions (id, user_id, csrf, user_agent, created_at, expires_at) VALUES (?, 'u1', 'csrfA', '', 0, ?)").bind(await sha256('ada-session-token-123456'), Date.now() + 864e5).run();
    hooks = [];
    globalThis.fetch = vi.fn(async (input: any, init: any = {}) => {
      const url = typeof input === 'string' ? input : input.url;
      if (url === 'https://weekly.example/kiepe-manifest.json') return new Response(JSON.stringify(MANIFEST), { headers: { 'content-type': 'application/json' } });
      if (url.startsWith('https://weekly.example/api/kiepe')) { hooks.push({ url, headers: new Headers(init.headers), body: String(init.body) }); return new Response('ok'); }
      return new Response('nope', { status: 404 });
    }) as any;
  });
  afterEach(() => { globalThis.fetch = realFetch; });

  async function installAndConnect() {
    const pre = await call('/api/extensions/preview', { method: 'POST', json: { url: 'https://weekly.example/kiepe-manifest.json' } });
    expect(pre.status).toBe(200);
    expect(pre.body.permissions.map((p: any) => p.id)).toEqual(['recipes:read', 'mealplan:read', 'mealplan:write']);
    expect(pre.body.webhookHost).toBe('weekly.example');
    const ins = await call('/api/extensions', { method: 'POST', json: { url: 'https://weekly.example/kiepe-manifest.json' } });
    expect(ins.status).toBe(201);
    const id = ins.body.extension.id;
    const con = await call(`/api/extensions/${id}/connect`, { method: 'POST', json: {} });
    const u = new URL(con.body.url);
    expect(u.origin + u.pathname).toBe('https://weekly.example/kiepe');
    expect(u.searchParams.get('kiepe')).toBe('https://kiepe.example');
    const code = u.searchParams.get('code')!;
    expect((await call('/api/extensions/exchange', { method: 'POST', as: null, json: { code, extension: 'andere' } })).status).toBe(400);
    const ex = await call('/api/extensions/exchange', { method: 'POST', as: null, json: { code, extension: 'weekly-test' } });
    expect(ex.status).toBe(200);
    expect(ex.body.token).toMatch(/^kp_/);
    expect(ex.body.secret).toMatch(/^kps_/);
    // Code gilt nur einmal
    expect((await call('/api/extensions/exchange', { method: 'POST', as: null, json: { code, extension: 'weekly-test' } })).status).toBe(400);
    return { id, token: ex.body.token as string, secret: ex.body.secret as string };
  }

  it('verbindet, beschränkt das Token und schickt signierte Ereignisse ohne Echo', async () => {
    const { id, token, secret } = await installAndConnect();

    // Rechte des Tokens
    expect((await call('/api/mealplan?from=2026-12-01&to=2026-12-31', { as: token })).status).toBe(200);
    expect((await call('/api/lists', { as: token })).status).toBe(403);
    expect((await call('/api/tokens', { as: token })).status).toBe(403);
    expect((await call('/api/extensions/self', { as: token })).body).toMatchObject({ extension: { id: 'weekly-test' }, events: ['mealplan.created', 'mealplan.updated', 'mealplan.deleted'] });
    const mcp = await worker.fetch(new Request('https://kiepe.example/mcp', { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' }), env, ctx);
    expect(mcp.status).toBe(403);
    // eigene Tokens-Liste zeigt das Erweiterungs-Token nicht
    expect((await call('/api/tokens')).body.tokens).toEqual([]);

    // In der App geplant: Webhook mit gültiger Signatur
    const created = await call('/api/mealplan', { method: 'POST', json: { day: '2026-12-07', title: 'Linsensuppe' } });
    expect(created.status).toBe(201);
    expect(hooks).toHaveLength(1);
    const h = hooks[0];
    expect(h.headers.get('x-kiepe-event')).toBe('mealplan.created');
    expect(h.headers.get('x-kiepe-signature')).toBe(await signPayload(secret, h.headers.get('x-kiepe-timestamp')!, h.body));
    const ev = JSON.parse(h.body);
    expect(ev).toMatchObject({ type: 'mealplan.created', extension: 'weekly-test', data: { id: created.body.id, day: '2026-12-07', title: 'Linsensuppe', recipeId: null } });

    // Verschoben: before/changed; Titel lässt sich ändern
    await call(`/api/mealplan/${created.body.id}`, { method: 'PATCH', json: { day: '2026-12-08', title: 'Linsensuppe mit Brot' } });
    expect(JSON.parse(hooks[1].body).data).toMatchObject({ day: '2026-12-08', title: 'Linsensuppe mit Brot', before: { day: '2026-12-07' }, changed: ['day', 'title'] });

    // Von der Erweiterung selbst geändert: kein Echo
    const own = await call('/api/mealplan', { method: 'POST', as: token, json: { day: '2026-12-09', title: 'Pizza' } });
    expect(own.status).toBe(201);
    await call(`/api/mealplan/${own.body.id}`, { method: 'DELETE', as: token });
    expect(hooks).toHaveLength(2);

    // Test-Ping
    const ping = await call(`/api/extensions/${id}/test`, { method: 'POST', json: {} });
    expect(ping.body).toMatchObject({ ok: true, status: 200 });
    expect(hooks.at(-1)!.headers.get('x-kiepe-event')).toBe('ping');

    // Ausgeschaltet: Token gilt nicht, keine Ereignisse
    await call(`/api/extensions/${id}`, { method: 'PATCH', json: { enabled: false } });
    expect((await call('/api/mealplan', { as: token })).status).toBe(401);
    const n = hooks.length;
    await call('/api/mealplan', { method: 'POST', json: { day: '2026-12-10', title: 'Reis' } });
    expect(hooks).toHaveLength(n);

    // Entfernen: Abschiedsereignis, Token widerrufen
    await call(`/api/extensions/${id}`, { method: 'PATCH', json: { enabled: true } });
    expect((await call(`/api/extensions/${id}`, { method: 'DELETE' })).status).toBe(200);
    expect(hooks.at(-1)!.headers.get('x-kiepe-event')).toBe('extension.disconnected');
    expect((await call('/api/mealplan', { as: token })).status).toBe(401);
    expect((await call('/api/extensions')).body.extensions).toEqual([]);
  });

  it('Rezeptsuche und Links für die App', async () => {
    const { token } = await installAndConnect();
    await call('/api/recipes', { method: 'POST', json: { title: 'Linsen-Dal', ingredients: ['200 g rote Linsen'] } });
    await call('/api/recipes', { method: 'POST', json: { title: 'Pizza' } });
    const r = await call('/api/recipes/search?q=linsen', { as: token });
    expect(r.status).toBe(200);
    expect(r.body.recipes.map((x: any) => x.title)).toEqual(['Linsen-Dal']);
    const links = await call('/api/extensions/links');
    expect(links.body.links).toEqual([expect.objectContaining({ place: 'mealplan', label: 'In Weekly', url: 'https://weekly.example/#{week}', icon: '🗓️' })]);
  });

  it('Admin kann Erweiterungen ausschalten', async () => {
    const { token } = await installAndConnect();
    expect((await call('/api/admin/settings', { method: 'PATCH', json: { extensions_enabled: 'false' } })).status).toBe(200);
    expect((await call('/api/mealplan', { as: token })).status).toBe(401);
    expect((await call('/api/extensions', { method: 'POST', json: { manifest: MANIFEST } })).status).toBe(403);
  });

  it('Update mit gleicher id ersetzt das Manifest und passt Rechte an', async () => {
    const { id, token } = await installAndConnect();
    const pre = await call('/api/extensions/preview', { method: 'POST', json: { manifest: { ...MANIFEST, version: '1.1.0', permissions: [...MANIFEST.permissions, 'lists:read'] } } });
    expect(pre.body.update).toEqual({ id, from: '1.0.0' });
    expect(pre.body.permissions.find((p: any) => p.id === 'lists:read').new).toBe(true);
    const up = await call('/api/extensions', { method: 'POST', json: { manifest: { ...MANIFEST, version: '1.1.0', permissions: [...MANIFEST.permissions, 'lists:read'] } } });
    expect(up.status).toBe(200);
    expect(up.body.extension.version).toBe('1.1.0');
    expect((await call('/api/lists', { as: token })).status).toBe(200);
  });
});
