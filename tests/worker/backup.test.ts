import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createEnv, hasSqlite } from '../support/d1';
import { migrate } from '../../worker/schema';
import { sha256 } from '../../worker/util';
import { addItems, createList } from '../../worker/lists';
import { createBackup, dailyBackup, listBackups, parseBackup, planPrune, pruneBackups, previewRestore, backupName, KEEP_DAILY, type BackupInfo } from '../../worker/backup';
import { prunePurchases, PURCHASE_RETENTION_DAYS } from '../../worker/maintenance';
import worker from '../../worker/index';

const ctx = { waitUntil: () => undefined, passThroughOnException: () => undefined } as any;
const user = { id: 'u1', email: 'a@example.org', name: 'Ada', role: 'admin', lang: 'de', theme: 'system', email_verified: 1, notify_push: 0, notify_digest: 0, default_list_id: null, created_at: 0 } as const;

/** Map-basierter Ersatz für einen R2-Bucket (put/get/list/delete). */
export function fakeR2() {
  const store = new Map<string, { bytes: Uint8Array; uploaded: Date; etag: string }>();
  let n = 0;
  const bucket = {
    store,
    async put(key: string, value: any) {
      const bytes = value instanceof Uint8Array ? value : new Uint8Array(await new Response(value).arrayBuffer());
      store.set(key, { bytes, uploaded: new Date(), etag: `e${++n}` });
    },
    async get(key: string) {
      const o = store.get(key);
      return o ? { etag: o.etag, arrayBuffer: async () => o.bytes.slice().buffer, body: new Blob([o.bytes]).stream() } : null;
    },
    async list(opts: { prefix?: string } = {}) {
      return { objects: [...store.entries()].filter(([k]) => k.startsWith(opts.prefix ?? '')).map(([key, o]) => ({ key, size: o.bytes.length, uploaded: o.uploaded })), truncated: false };
    },
    async delete(keys: string | string[]) { for (const k of Array.isArray(keys) ? keys : [keys]) store.delete(k); },
  };
  return bucket;
}

async function setup() {
  const { env } = createEnv();
  env.PHOTOS = fakeR2();
  await migrate(env.DB);
  await env.DB.prepare("INSERT INTO users (id, email, name, password_hash, role, created_at) VALUES ('u1', 'a@example.org', 'Ada', 'x', 'admin', 0)").run();
  const listId = await createList(env, { ...user }, { name: 'Einkauf' });
  await addItems(env, user, listId, [{ name: 'Milch', spec: '1 l' }, { name: 'Brot' }]);
  await env.DB.prepare("INSERT INTO settings (key, value) VALUES ('rev_library', 'abc'), ('rev_d1r:2026-01-01', '5'), ('instance_name', 'Testhof')").run();
  await env.DB.prepare("INSERT INTO photos (id, user_id, mime, data, r2, created_at) VALUES ('p-r2', 'u1', 'image/png', NULL, 1, 1), ('p-d1', 'u1', 'image/png', 'AAAA', 0, 1)").run();
  const token = 'session-token-1234567890';
  await env.DB.prepare("INSERT INTO sessions (id, user_id, csrf, user_agent, created_at, expires_at) VALUES (?, 'u1', 'csrf1', '', 0, ?)").bind(await sha256(token), Date.now() + 864e5).run();
  const call = (path: string, init: RequestInit = {}) => {
    const headers = new Headers(init.headers);
    headers.set('cookie', `kiepe_session=${token}`);
    headers.set('x-csrf-token', 'csrf1');
    if (init.body) headers.set('content-type', 'application/json');
    return worker.fetch(new Request(`https://kiepe.example${path}`, { ...init, headers }), env, ctx);
  };
  return { env, listId, call };
}

describe.skipIf(!hasSqlite)('Sicherung nach R2', () => {
  let s: Awaited<ReturnType<typeof setup>>;
  beforeEach(async () => { s = await setup(); });

  it('schreibt ein gzip-JSON ohne Sitzungen, Zähler und Foto-Inhalte', async () => {
    const r = await createBackup(s.env, 'daily', Date.UTC(2026, 11, 3, 3));
    expect(r.name).toBe('2026-12-03.json.gz');
    const obj = await s.env.PHOTOS.get('backups/2026-12-03.json.gz');
    const bytes = new Uint8Array(await obj.arrayBuffer());
    expect([bytes[0], bytes[1]]).toEqual([0x1f, 0x8b]); // gzip
    const b = await parseBackup(await obj.arrayBuffer());
    expect(Object.keys(b.tables)).toEqual(expect.arrayContaining(['users', 'lists', 'list_items', 'settings', 'photos']));
    for (const skip of ['sessions', 'rate_limits', 'idempotency_keys', 'ai_usage', 'errors', 'd1_migrations']) expect(b.tables[skip]).toBeUndefined();
    const items = b.tables.list_items;
    expect(items.rows.map((row) => row[items.columns.indexOf('name')]).sort()).toEqual(['Brot', 'Milch']);
    const st = b.tables.settings;
    expect(st.rows.map((row) => row[0])).toEqual(['instance_name']); // rev_… (auch D1-Zähler) fehlt
    expect(b.tables.photos.rows.map((row) => row[0])).toEqual(['p-r2']); // nur R2-Verweise, ohne Inhalt
    expect(JSON.stringify(b.tables.photos)).not.toContain('AAAA');
  });

  it('pagt große Tabellen und liest jede Zeile einmal', async () => {
    const stmts = Array.from({ length: 4500 }, (_, i) => s.env.DB.prepare("INSERT INTO purchases (id, name, purchased_at) VALUES (?, 'x', ?)").bind(`p${i}`, i));
    await s.env.DB.batch(stmts);
    await createBackup(s.env, 'daily', Date.UTC(2026, 11, 3));
    const b = await parseBackup(await (await s.env.PHOTOS.get('backups/2026-12-03.json.gz')).arrayBuffer());
    expect(b.tables.purchases.rows).toHaveLength(4500);
    expect(new Set(b.tables.purchases.rows.map((r) => r[0])).size).toBe(4500);
  });

  it('der Cron sichert nur mit R2 und nicht im kritischen Stand', async () => {
    expect(await dailyBackup(s.env, true)).toBeNull();
    expect(await dailyBackup({ ...s.env, PHOTOS: undefined }, false)).toBeNull();
    expect(s.env.PHOTOS.store.size).toBe(0);
    const r = await dailyBackup(s.env, false, Date.UTC(2026, 11, 3));
    expect(r?.name).toBe('2026-12-03.json.gz');
    expect((await listBackups(s.env)).map((b) => b.name)).toEqual(['2026-12-03.json.gz']);
  });

  it('bewahrt 14 tägliche und 8 wöchentliche (sonntags) auf, älteres fliegt raus', () => {
    const mk = (d: Date, kind: BackupInfo['kind'] = 'daily'): BackupInfo => ({ name: kind === 'daily' ? d.toISOString().slice(0, 10) + '.json.gz' : backupName(kind, d.getTime()), kind, size: 1, at: d.getTime() });
    const t0 = Date.UTC(2026, 11, 3, 12);
    const list = Array.from({ length: 100 }, (_, i) => mk(new Date(t0 - i * 864e5)));
    const drop = new Set(planPrune(list, t0));
    const keep = list.filter((b) => !drop.has(b.name)).map((b) => b.name);
    const daily = keep.slice(0, KEEP_DAILY);
    expect(daily).toEqual(list.slice(0, KEEP_DAILY).map((b) => b.name));
    const rest = keep.slice(KEEP_DAILY);
    expect(rest).toHaveLength(8);
    for (const n of rest) expect(new Date(`${n.slice(0, 10)}T12:00:00Z`).getUTCDay()).toBe(0);
    // handgemachte Sicherungen: 14 Tage
    const old = mk(new Date(t0 - 20 * 864e5), 'manual'); const young = mk(new Date(t0 - 2 * 864e5), 'undo');
    expect(planPrune([old, young], t0)).toEqual([old.name]);
  });

  it('pruneBackups löscht im Bucket', async () => {
    for (let i = 0; i < 20; i++) await s.env.PHOTOS.put(`backups/${new Date(Date.UTC(2026, 10, 1) + i * 864e5).toISOString().slice(0, 10)}.json.gz`, new Uint8Array([1]));
    await s.env.PHOTOS.put('photos/abc', new Uint8Array([1]));
    const dropped = await pruneBackups(s.env, Date.UTC(2026, 10, 25));
    expect(dropped.length).toBeGreaterThan(0);
    expect(s.env.PHOTOS.store.has('photos/abc')).toBe(true);
    expect((await listBackups(s.env)).length).toBe(20 - dropped.length);
  });

  it('Admin-API: sichern, Vorschau, Wiederherstellen mit Token und Rückgängig-Punkt', async () => {
    const made = await s.call('/api/admin/backups', { method: 'POST' });
    expect(made.status).toBe(201);
    const { name } = (await made.json()) as any;
    expect(((await (await s.call('/api/admin/backups')).json()) as any).backups.map((b: any) => b.name)).toEqual([name]);

    // danach ändern: Artikel löschen, Liste umbenennen, neue Person, neuer Artikel
    await s.env.DB.prepare("DELETE FROM list_items WHERE name = 'Brot'").run();
    await s.env.DB.prepare("UPDATE lists SET name = 'Kaputt' WHERE id = ?").bind(s.listId).run();
    await s.env.DB.prepare("INSERT INTO users (id, email, name, password_hash, role, created_at) VALUES ('u2', 'b@example.org', 'Bob', 'x', 'user', 0)").run();
    await s.env.DB.prepare("UPDATE settings SET value = 'Neu' WHERE key = 'instance_name'").run();

    const pv: any = await (await s.call(`/api/admin/backups/${name}/restore`)).json();
    const by = Object.fromEntries(pv.tables.map((t: any) => [t.table, t]));
    expect(by.list_items).toMatchObject({ now: 1, backup: 2, add: 1, change: 0, remove: 0 });
    expect(by.lists).toMatchObject({ change: 1 });
    expect(by.users).toMatchObject({ now: 2, backup: 1, remove: 1 });
    expect(by.settings).toMatchObject({ change: 1 });
    expect(by.audit_log).toBeUndefined(); // Protokoll wird nur ergänzt, nie zurückgedreht    expect(pv.token).toBeTruthy();

    const bad = await s.call(`/api/admin/backups/${name}/restore`, { method: 'POST', body: JSON.stringify({ token: 'falsch-falsch' }) });
    expect(bad.status).toBe(409);
    expect(((await s.env.DB.prepare('SELECT name FROM lists').first()) as any).name).toBe('Kaputt');

    const ok = await s.call(`/api/admin/backups/${name}/restore`, { method: 'POST', body: JSON.stringify({ token: pv.token }) });
    expect(ok.status).toBe(200);
    const res: any = await ok.json();
    expect(res.total).toMatchObject({ add: 1, remove: 1 });
    expect(((await s.env.DB.prepare('SELECT name FROM lists').first()) as any).name).toBe('Einkauf');
    expect((await s.env.DB.prepare('SELECT name FROM list_items ORDER BY name').all()).results.map((r: any) => r.name)).toEqual(['Brot', 'Milch']);
    expect(await s.env.DB.prepare("SELECT id FROM users WHERE id = 'u2'").first()).toBeNull();
    expect(((await s.env.DB.prepare("SELECT value FROM settings WHERE key = 'instance_name'").first()) as any).value).toBe('Testhof');
    // Sitzung, Zähler und D1-Foto bleiben unangetastet
    expect(await s.env.DB.prepare('SELECT 1 FROM sessions').first()).not.toBeNull();
    expect(await s.env.DB.prepare("SELECT 1 FROM settings WHERE key LIKE 'rev_d1r:%'").first()).not.toBeNull();
    expect(await s.env.DB.prepare("SELECT 1 FROM photos WHERE id = 'p-d1'").first()).not.toBeNull();

    // der Rückgängig-Punkt enthält den Stand von vorher (inklusive Bob)
    const undo = (await listBackups(s.env)).find((b) => b.kind === 'undo')!;
    expect(undo.name).toBe(res.undo);
    const ub = await parseBackup(await (await s.env.PHOTOS.get(`backups/${undo.name}`)).arrayBuffer());
    expect(ub.tables.users.rows.map((r) => r[0]).sort()).toEqual(['u1', 'u2']);
    // nach der Wiederherstellung gibt es nichts mehr zu ersetzen
    const again = await previewRestore(s.env, name);
    expect(again.tables.filter((t) => t.table !== 'settings')).toEqual([]); // (settings: der Katalog-Zähler nach dem Wiederherstellen)
  });

  it('lehnt ungültige Namen und Nicht-Admins ab, ohne R2 antwortet die Liste leer', async () => {
    expect((await s.call('/api/admin/backups/..%2Fsecret/restore')).status).toBe(400);
    expect((await s.call('/api/admin/backups/gibts-nicht.json.gz/restore')).status).toBe(400);
    expect((await s.call('/api/admin/backups/2020-01-01.json.gz/restore')).status).toBe(404);
    const { PHOTOS: _p, ...noR2 } = s.env;
    const r = await worker.fetch(new Request('https://kiepe.example/api/admin/backups', { headers: { cookie: `kiepe_session=session-token-1234567890` } }), noR2 as any, ctx);
    expect(await r.json()).toEqual({ available: false, backups: [] });
  });
});

describe.skipIf(!hasSqlite)('Kaufhistorie aufräumen', () => {
  it('löscht Käufe älter als 3 Jahre in Batches und lässt neuere stehen', async () => {
    const { env } = await setup();
    const t = Date.UTC(2026, 11, 3);
    const old = t - (PURCHASE_RETENTION_DAYS + 5) * 864e5;
    const fresh = t - 10 * 864e5;
    const stmts = [
      ...Array.from({ length: 1200 }, (_, i) => env.DB.prepare("INSERT INTO purchases (id, name, purchased_at) VALUES (?, 'alt', ?)").bind(`o${i}`, old - i)),
      ...Array.from({ length: 5 }, (_, i) => env.DB.prepare("INSERT INTO purchases (id, name, purchased_at) VALUES (?, 'neu', ?)").bind(`n${i}`, fresh)),
    ];
    await env.DB.batch(stmts);
    expect(await prunePurchases(env, t)).toBe(1200);
    expect(((await env.DB.prepare('SELECT COUNT(*) AS n FROM purchases').first()) as any).n).toBe(5);
    expect(await prunePurchases(env, t)).toBe(0);
    const plan = (await env.DB.prepare('EXPLAIN QUERY PLAN SELECT id FROM purchases WHERE purchased_at < ? LIMIT 5').bind(1).all()).results.map((r: any) => r.detail).join(' ');
    expect(plan).toContain('idx_purchases_time');
  });
});
