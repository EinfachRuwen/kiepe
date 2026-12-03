import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createEnv, hasSqlite } from '../support/d1';
import { migrate } from '../../worker/schema';
import { sha256 } from '../../worker/util';
import { cleanupErrors, ERROR_DAILY_MAX, listErrors, normalizePath, recordError, resetErrorState } from '../../worker/errors';
import { sendMail } from '../../worker/email';
import { invalidateSettings } from '../../worker/db';
import worker from '../../worker/index';

const ctx = { waitUntil: () => undefined, passThroughOnException: () => undefined } as any;
const rows = async (env: any) => (await env.DB.prepare('SELECT * FROM errors ORDER BY at').all()).results as any[];

describe('Pfade ohne IDs', () => {
  it('ersetzt IDs und schneidet die Query ab', () => {
    expect(normalizePath('/api/lists/abcdefghijklmnop1234/items?x=1')).toBe('/api/lists/:id/items');
    expect(normalizePath('/api/recipes/import')).toBe('/api/recipes/import');
  });
});

describe.skipIf(!hasSqlite)('Fehlerübersicht', () => {
  let env: any;
  beforeEach(async () => {
    resetErrorState();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-03T10:00:00Z'));
    env = createEnv().env;
    await migrate(env.DB);
  });
  afterEach(() => vi.useRealTimers());

  it('zählt gleiche Fehler innerhalb von 10 Minuten hoch statt neue Zeilen anzulegen', async () => {
    const e = { kind: 'import' as const, code: 'social_blocked', message: 'Instagram blockiert', path: 'instagram.com' };
    await recordError(env, e);
    vi.setSystemTime(new Date('2026-12-03T10:02:00Z'));
    await recordError(env, e);
    vi.setSystemTime(new Date('2026-12-03T10:05:00Z'));
    await recordError(env, e);
    let r = await rows(env);
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ kind: 'import', code: 'social_blocked', path: 'instagram.com', count: 3 });
    // anderer Pfad = andere Zeile
    await recordError(env, { ...e, path: 'tiktok.com' });
    expect(await rows(env)).toHaveLength(2);
    // nach mehr als 10 Minuten ohne Wiederholung: neue Zeile
    vi.setSystemTime(new Date('2026-12-03T10:30:00Z'));
    await recordError(env, e);
    r = await rows(env);
    expect(r).toHaveLength(3);
    expect(r.filter((x) => x.path === 'instagram.com').map((x) => x.count)).toEqual([3, 1]);
  });

  it('schreibt Wiederholungen binnen einer Minute gar nicht erst, trägt sie aber nach', async () => {
    let writes = 0;
    const spy = { ...env, DB: { prepare: (sql: string) => { writes++; return env.DB.prepare(sql); } } };
    const e = { kind: 'ai' as const, code: 'quota', message: 'weg', path: 'image' };
    for (let i = 0; i < 20; i++) await recordError(spy, e);
    expect(writes).toBe(2); // UPDATE (0 Treffer) + INSERT, danach nur noch im Speicher
    vi.setSystemTime(new Date('2026-12-03T10:03:00Z'));
    await recordError(spy, e);
    expect((await rows(env))[0].count).toBe(1 + 19 + 1);
  });

  it('begrenzt die Schreibvorgänge pro Tag', async () => {
    for (let i = 0; i < ERROR_DAILY_MAX + 50; i++) await recordError(env, { kind: 'other', code: `c${i}`, path: 'x' });
    expect(await rows(env)).toHaveLength(ERROR_DAILY_MAX);
    vi.setSystemTime(new Date('2026-12-04T10:00:00Z'));
    await recordError(env, { kind: 'other', code: 'neu', path: 'x' });
    expect(await rows(env)).toHaveLength(ERROR_DAILY_MAX + 1);
  });

  it('wirft nie, auch wenn die Datenbank fehlt', async () => {
    await expect(recordError({ DB: { prepare: () => { throw new Error('kaputt'); } } } as any, { kind: 'd1', code: 'x' })).resolves.toBeUndefined();
  });

  it('räumt nach 30 Tagen auf und listet nach Tagen', async () => {
    await env.DB.prepare("INSERT INTO errors (id, at, kind, code, message, path, count) VALUES ('a', ?, 'ai', 'x', 'alt', '', 1), ('b', ?, 'ai', 'y', 'mittel', '', 1), ('c', ?, 'ai', 'z', 'neu', '', 1)")
      .bind(Date.now() - 31 * 864e5, Date.now() - 10 * 864e5, Date.now() - 864e5).run();
    expect((await listErrors(env, 7)).map((e) => e.code)).toEqual(['z']);
    expect((await listErrors(env, 30)).map((e) => e.code)).toEqual(['z', 'y']);
    await cleanupErrors(env);
    expect((await rows(env)).map((e) => e.id)).toEqual(['b', 'c']);
  });

  it('E-Mail-Fehler werden erfasst, fehlende Einrichtung nicht', async () => {
    expect((await sendMail(env, { to: 'a@example.org', subject: 's', heading: 'h', paragraphs: [] })).sent).toBe(false);
    expect(await rows(env)).toHaveLength(0);
    await env.DB.prepare("INSERT INTO settings (key, value) VALUES ('email_provider', 'webhook'), ('email_webhook_url', 'https://relay.example/send'), ('email_from', 'k@example.org')").run();
    invalidateSettings(env);
    const real = globalThis.fetch;
    globalThis.fetch = (async () => new Response('nope', { status: 502 })) as any;
    try { await sendMail(env, { to: 'a@example.org', subject: 's', heading: 'h', paragraphs: [] }); } finally { globalThis.fetch = real; }
    expect(await rows(env)).toMatchObject([{ kind: 'email', code: 'webhook_502', path: 'webhook' }]);
  });

  it('500er der API landen in der Übersicht, GET /api/admin/errors liefert sie', async () => {
    await env.DB.prepare("INSERT INTO users (id, email, name, password_hash, role, created_at) VALUES ('u1', 'a@example.org', 'Ada', 'x', 'admin', 0)").run();
    const token = 'session-token-1234567890';
    await env.DB.prepare("INSERT INTO sessions (id, user_id, csrf, user_agent, created_at, expires_at) VALUES (?, 'u1', 'csrf1', '', 0, ?)").bind(await sha256(token), Date.now() + 864e5).run();
    const headers = { cookie: `kiepe_session=${token}`, 'x-csrf-token': 'csrf1' };
    const broken = { ...env, DB: { ...env.DB, prepare: (sql: string) => { if (/FROM users u\b.*ORDER BY u\.created_at/s.test(sql)) throw new Error('D1_ERROR: boom'); return env.DB.prepare(sql); }, batch: env.DB.batch.bind(env.DB) } };
    const r = await worker.fetch(new Request('https://kiepe.example/api/admin/users', { headers }), broken as any, ctx);
    expect(r.status).toBe(500);
    await new Promise((res) => setTimeout(res, 20));
    const list: any = await (await worker.fetch(new Request('https://kiepe.example/api/admin/errors?days=7', { headers }), env, ctx)).json();
    expect(list.errors).toHaveLength(1);
    expect(list.errors[0]).toMatchObject({ kind: 'd1', code: 'internal', path: 'GET /api/admin/users', count: 1 });
  });
});
