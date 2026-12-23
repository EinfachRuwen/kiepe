// Anmeldung der Kiepe-App: PKCE, Einmal-Codes, Token-Tausch bei Funklöchern, Missbrauch, Verwaltung nur mit Freigabe, Mitteilungen.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createEnv, hasSqlite } from '../support/d1';
import { migrate } from '../../worker/schema';
import { createList } from '../../worker/lists';
import { sha256 } from '../../worker/util';
import { ACCESS_MS, REUSE_GRACE_MS } from '../../worker/oauth';
import worker from '../../worker/index';

const ctx = { waitUntil: () => undefined, passThroughOnException: () => undefined } as any;
const VERIFIER = 'v'.repeat(64);
const REDIRECT = 'kiepe://oauth';

describe.skipIf(!hasSqlite)('OAuth für die Kiepe-App', () => {
  let env: any;
  const browser = (method: string, path: string, as: string, json?: unknown) => worker.fetch(new Request(`https://kiepe.example${path}`, {
    method, ...(json === undefined ? {} : { body: JSON.stringify(json) }), headers: { cookie: `kiepe_session=sess-${as}`, 'x-csrf-token': `c-${as}`, 'content-type': 'application/json' },
  }), env, ctx);
  const app = (method: string, path: string, token: string, json?: unknown) => worker.fetch(new Request(`https://kiepe.example${path}`, {
    method, ...(json === undefined ? {} : { body: JSON.stringify(json) }), headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
  }), env, ctx);
  const token = (params: Record<string, string>) => worker.fetch(new Request('https://kiepe.example/api/oauth/token', { method: 'POST', body: new URLSearchParams({ client_id: 'kiepe-app', ...params }) }), env, ctx);
  const authorize = async (as: string, over: Record<string, unknown> = {}) => browser('POST', '/api/oauth/authorize', as, { clientId: 'kiepe-app', redirectUri: REDIRECT, state: 'zustand-123', codeChallenge: await sha256(VERIFIER), codeChallengeMethod: 'S256', ...over });
  const codeFor = async (as: string, over: Record<string, unknown> = {}) => new URL(((await (await authorize(as, over)).json()) as any).redirect).searchParams.get('code')!;
  const exchange = (code: string, over: Record<string, string> = {}) => token({ grant_type: 'authorization_code', code, redirect_uri: REDIRECT, code_verifier: VERIFIER, device: 'Testgerät', platform: 'ios', ...over });
  const login = async (as: string, over: Record<string, unknown> = {}) => (await (await exchange(await codeFor(as, over))).json()) as any;
  const refresh = (t: string) => token({ grant_type: 'refresh_token', refresh_token: t });

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: 1_800_000_000_000 });
    ({ env } = createEnv());
    await migrate(env.DB);
    for (const [id, role] of [['ada', 'admin'], ['bo', 'user']]) {
      await env.DB.prepare('INSERT INTO users (id, email, name, password_hash, role, email_verified, created_at) VALUES (?, ?, ?, ?, ?, 1, 0)').bind(id, `${id}@example.org`, id, 'x', role).run();
      await env.DB.prepare('INSERT INTO sessions (id, user_id, csrf, created_at, expires_at) VALUES (?, ?, ?, 0, ?)').bind(await sha256(`sess-${id}`), id, `c-${id}`, Date.now() + 1e11).run();
    }
  });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  it('meldet an und gilt als die Person selbst', async () => {
    const r = await authorize('bo');
    const { redirect } = (await r.json()) as any;
    expect(redirect).toMatch(/^kiepe:\/\/oauth\?code=[A-Za-z0-9]{40}&state=zustand-123$/);
    const t = (await (await exchange(new URL(redirect).searchParams.get('code')!)).json()) as any;
    expect(t).toMatchObject({ token_type: 'Bearer', expires_in: 3600, scope: 'read write' });
    const me = (await (await app('GET', '/api/me', t.access_token)).json()) as any;
    expect(me).toMatchObject({ via: 'app', user: { id: 'bo' } });
    expect((await app('GET', '/api/tokens', t.access_token)).status).toBe(200);
    expect((await app('POST', '/api/lists', t.access_token, { name: 'Neu' })).status).toBeLessThan(300);
    // gespeichert sind nur Hashes
    const dump = JSON.stringify((await env.DB.prepare('SELECT * FROM app_logins').all()).results);
    expect(dump).not.toContain(t.access_token); expect(dump).not.toContain(t.refresh_token);
  });

  it('lehnt falsche PKCE-Prüfung, fremde Rücksprungadresse, fremde App und abgelaufene Codes ab', async () => {
    expect((await exchange(await codeFor('bo'), { code_verifier: 'x'.repeat(64) })).status).toBe(400);
    expect((await exchange(await codeFor('bo'), { redirect_uri: 'https://evil.example' })).status).toBe(400);
    expect((await authorize('bo', { redirectUri: 'https://evil.example/cb' })).status).toBe(400);
    expect((await authorize('bo', { clientId: 'constructor' })).status).toBe(400);
    expect((await authorize('bo', { codeChallengeMethod: 'plain' })).status).toBe(400);
    const late = await codeFor('bo');
    vi.setSystemTime(Date.now() + 3 * 60_000);
    expect((await exchange(late)).status).toBe(400);
  });

  it('beendet die Anmeldung, wenn ein Code zweimal eingelöst wird', async () => {
    const code = await codeFor('bo');
    const t = (await (await exchange(code)).json()) as any;
    expect((await exchange(code)).status).toBe(400);
    expect((await app('GET', '/api/me', t.access_token)).status).toBe(401);
  });

  it('erneuert Tokens und liefert nach einem Funkloch dasselbe Paar noch einmal', async () => {
    const t1 = await login('bo');
    vi.setSystemTime(Date.now() + ACCESS_MS + 1);
    expect((await app('GET', '/api/me', t1.access_token)).status).toBe(401);
    const t2 = (await (await refresh(t1.refresh_token)).json()) as any;
    expect(t2.refresh_token).not.toBe(t1.refresh_token);
    // Antwort ging verloren, Stunden später neuer Versuch mit dem alten Token
    vi.setSystemTime(Date.now() + 5 * ACCESS_MS);
    const again = (await (await refresh(t1.refresh_token)).json()) as any;
    expect(again).toMatchObject({ access_token: t2.access_token, refresh_token: t2.refresh_token });
    expect((await app('GET', '/api/me', again.access_token)).status).toBe(200);
  });

  it('gleichzeitige Erneuerungen liefern dasselbe Paar', async () => {
    const t1 = await login('bo');
    const [a, b] = (await Promise.all([refresh(t1.refresh_token), refresh(t1.refresh_token)].map(async (r) => (await r).json()))) as any[];
    expect(a.refresh_token).toBe(b.refresh_token);
    expect(a.access_token).toBe(b.access_token);
  });

  it('beendet die Anmeldung, wenn ein altes Refresh-Token nach Gebrauch des neuen auftaucht', async () => {
    const t1 = await login('bo');
    const t2 = (await (await refresh(t1.refresh_token)).json()) as any;
    expect((await app('GET', '/api/me', t2.access_token)).status).toBe(200);
    expect((await refresh(t1.refresh_token)).status).toBe(200); // zweiter Prozess der App, kurz danach
    vi.setSystemTime(Date.now() + REUSE_GRACE_MS + 1);
    expect((await refresh(t1.refresh_token)).status).toBe(400);
    expect((await app('GET', '/api/me', t2.access_token)).status).toBe(401);
  });

  it('Verwaltung nur für Admins und nur mit ausdrücklicher Freigabe', async () => {
    expect((await app('GET', '/api/admin/users', (await login('ada')).access_token)).status).toBe(403);
    expect((await app('GET', '/api/admin/users', (await login('ada', { admin: true })).access_token)).status).toBe(200);
    const bo = await login('bo', { admin: true });
    expect(bo.scope).toBe('read write');
    expect((await app('GET', '/api/admin/users', bo.access_token)).status).toBe(403);
    expect((await browser('GET', '/api/admin/users', 'ada')).status).toBe(200);
  });

  it('App-Anmeldungen und Zugangstokens können keine neuen Anmeldungen erzeugen', async () => {
    const t = await login('bo');
    expect((await app('POST', '/api/oauth/connect', t.access_token, {})).status).toBe(403);
    expect((await app('POST', '/api/oauth/authorize', t.access_token, {})).status).toBe(403);
    await env.DB.prepare("INSERT INTO api_tokens (id, user_id, name, token_hash, prefix, scopes, created_at) VALUES ('x', 'bo', 'x', ?, 'kp_', 'read,write', 0)").bind(await sha256('kp_x')).run();
    for (const [m, p] of [['GET', '/api/oauth/logins'], ['DELETE', '/api/oauth/logins/x'], ['GET', '/api/app/inbox'], ['GET', '/api/tokens'], ['GET', '/api/me/sessions']]) expect((await app(m, p, 'kp_x')).status, p).toBe(403);
  });

  it('QR-Code: verbindet genau einmal und läuft nach fünf Minuten ab', async () => {
    const make = async () => new URL(((await (await browser('POST', '/api/oauth/connect', 'bo', {})).json()) as any).link);
    const link = await make();
    expect(link.protocol).toBe('kiepe:'); expect(link.searchParams.get('url')).toBe('https://kiepe.example');
    const connect = (code: string) => token({ grant_type: 'urn:kiepe:connect', code, device: 'Handy', platform: 'android' });
    // ein QR-Code lässt sich nicht als normaler Code (ohne PKCE) einlösen
    expect((await exchange(link.searchParams.get('code')!)).status).toBe(400);
    expect((await connect(link.searchParams.get('code')!)).status).toBe(200);
    expect((await connect(link.searchParams.get('code')!)).status).toBe(400);
    const late = await make();
    vi.setSystemTime(Date.now() + 6 * 60_000);
    expect((await connect(late.searchParams.get('code')!)).status).toBe(400);
  });

  it('Geräte sehen und abmelden, nur die eigenen', async () => {
    const t = await login('bo'); const other = await login('ada');
    const { logins } = (await (await app('GET', '/api/oauth/logins', t.access_token)).json()) as any;
    expect(logins).toHaveLength(1);
    expect(logins[0]).toMatchObject({ device: 'Testgerät', platform: 'ios', current: true, admin: false });
    expect((await browser('DELETE', `/api/oauth/logins/${other.login_id}`, 'bo')).status).toBe(404);
    expect((await browser('DELETE', `/api/oauth/logins/${t.login_id}`, 'bo')).status).toBe(200);
    expect((await app('GET', '/api/me', t.access_token)).status).toBe(401);
    await worker.fetch(new Request('https://kiepe.example/api/oauth/revoke', { method: 'POST', body: new URLSearchParams({ token: other.refresh_token }) }), env, ctx);
    expect((await app('GET', '/api/me', other.access_token)).status).toBe(401);
  });

  it('„Überall sonst abmelden“ und Sperren beenden auch die App', async () => {
    const a = await login('bo'); const b = await login('bo');
    expect((await app('POST', '/api/me/logout-others', a.access_token, {})).status).toBe(200);
    expect((await app('GET', '/api/me', a.access_token)).status).toBe(200);
    expect((await app('GET', '/api/me', b.access_token)).status).toBe(401);
    expect((await browser('GET', '/api/me/sessions', 'bo')).status).toBe(401);
    expect((await browser('PATCH', '/api/admin/users/bo', 'ada', { disabled: true })).status).toBe(200);
    expect((await app('GET', '/api/me', a.access_token)).status).toBe(401);
  });

  it('Mitteilungen landen im Postfach der App', async () => {
    const ada = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind('ada').first();
    const listId = await createList(env, ada, { name: 'Einkauf' });
    await env.DB.prepare("INSERT INTO list_members (list_id, user_id, role, joined_at) VALUES (?, 'bo', 'editor', 0)").bind(listId).run();
    const t = await login('bo');
    const start = (await (await app('GET', '/api/app/inbox', t.access_token)).json()) as any;
    expect(start).toEqual({ last: 0, messages: [] });
    const r = (await (await browser('POST', `/api/lists/${listId}/notify`, 'ada', { type: 'going' })).json()) as any;
    expect(r).toMatchObject({ recipients: 1, reachable: 1 });
    expect(r.message).toBe('An 1 Person gesendet.');
    const inbox = (await (await app('GET', `/api/app/inbox?after=${start.last}`, t.access_token)).json()) as any;
    expect(inbox.messages).toHaveLength(1);
    expect(inbox.messages[0]).toMatchObject({ title: 'Einkauf', url: `/lists/${listId}` });
    expect(((await (await app('GET', `/api/app/inbox?after=${inbox.last}`, t.access_token)).json()) as any).messages).toEqual([]);
    // ohne App-Anmeldung wird nichts abgelegt
    expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM app_inbox WHERE user_id = 'ada'").first()).n).toBe(0);
  });
});
