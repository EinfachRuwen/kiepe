import { describe, it, expect, beforeEach } from 'vitest';
import { Hono } from 'hono';
import { createEnv, hasSqlite } from '../support/d1';
import { migrate, MIGRATIONS } from '../../worker/schema';
import { addItems, createList, listVersion, deleteItem } from '../../worker/lists';
import { listRoutes } from '../../worker/routes/lists';
import { recipeRoutes } from '../../worker/routes/recipes';
import { bumpLibraryRev, mayChangeLibrary } from '../../worker/etag';
import { getSettings, invalidateSettings, rateLimit, setSetting } from '../../worker/db';
import { D1Guard, blockedAt, budgetsFrom, guardDb, guardOf } from '../../worker/d1guard';
import { memo } from '../../worker/memo';
import { adminRoutes } from '../../worker/routes/admin';

const user = { id: 'u1', email: 'a@example.org', name: 'Ada', role: 'admin', lang: 'de', theme: 'system', email_verified: 1, notify_push: 0, notify_digest: 0, default_list_id: null, created_at: 0 } as const;

async function setup() {
  const { env } = createEnv();
  await migrate(env.DB);
  await env.DB.prepare("INSERT INTO users (id, email, name, password_hash, role, created_at) VALUES ('u1', 'a@example.org', 'Ada', 'x', 'admin', 0)").run();
  const listId = await createList(env, { ...user }, { name: 'Einkauf' });
  const app = new Hono<any>();
  app.use('*', async (c, next) => { c.set('auth', { user, via: 'session', csrf: 'x', scopes: ['read', 'write', 'admin'] }); await next(); });
  app.route('/api/lists', listRoutes);
  app.route('/api', recipeRoutes);
  return { env, listId, app };
}

const plan = (env: any, sql: string, ...params: unknown[]): string =>
  env.DB.raw.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...params).map((r: any) => r.detail).join(' | ');

describe.skipIf(!hasSqlite)('Migration 0012 und Schema-Prüfung', () => {
  it('legt die Indizes an und braucht beim zweiten Start nur eine Abfrage', async () => {
    const { env } = createEnv();
    expect(await migrate(env.DB)).toEqual(MIGRATIONS.map((m) => m.name));
    const idx = (await env.DB.prepare("SELECT name FROM sqlite_master WHERE type = 'index'").all()).results.map((r: any) => r.name);
    for (const n of ['idx_items_list_upd', 'idx_items_photo', 'idx_recipes_source', 'idx_meal_recipe', 'idx_meal_day', 'idx_stores_user', 'idx_activity_time', 'idx_photos_cleanup']) expect(idx).toContain(n);
    const seen: string[] = [];
    const spy = { prepare: (sql: string) => { seen.push(sql); return env.DB.prepare(sql); }, batch: env.DB.batch.bind(env.DB) };
    expect(await migrate(spy as any)).toEqual([]);
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatch(/d1_migrations/);
  });

  it('holt eine ältere Datenbank ohne die neue Migration nach', async () => {
    const { env } = createEnv();
    await migrate(env.DB);
    for (const n of ['idx_items_list_upd', 'idx_stores_user']) env.DB.raw.exec(`DROP INDEX ${n}`);
    env.DB.raw.exec("DELETE FROM d1_migrations WHERE name IN ('0012_indizes.sql', '0013_preise.sql', '0014_fehler_und_kaufhistorie.sql', '0015_einstieg_erneut.sql', '0016_erweiterungen.sql', '0017_einkaeufe.sql', '0018_artikel_und_produkte.sql', '0019_app_anmeldung.sql')");
    expect(await migrate(env.DB)).toEqual(['0012_indizes.sql']);
    expect(await migrate(env.DB)).toEqual([]);
  });

  it('holt die Preise-Tabelle (0013) nach und legt ihre Indizes an', async () => {
    const { env } = createEnv();
    await migrate(env.DB);
    env.DB.raw.exec('DROP TABLE prices');
    env.DB.raw.exec("DELETE FROM d1_migrations WHERE name IN ('0013_preise.sql', '0014_fehler_und_kaufhistorie.sql', '0015_einstieg_erneut.sql', '0016_erweiterungen.sql', '0017_einkaeufe.sql', '0018_artikel_und_produkte.sql', '0019_app_anmeldung.sql')");
    expect(await migrate(env.DB)).toEqual(['0013_preise.sql', '0017_einkaeufe.sql', '0018_artikel_und_produkte.sql']);
    const idx = (await env.DB.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'prices'").all()).results.map((r: any) => r.name);
    expect(idx).toEqual(expect.arrayContaining(['idx_prices_user_norm', 'idx_prices_store']));
    expect(plan(env, "SELECT price_cents FROM prices WHERE user_id = ? AND norm = ? ORDER BY bought_at DESC", 'u', 'milch')).toContain('idx_prices_user_norm');
  });
});

describe.skipIf(!hasSqlite)('Abfragepläne nutzen Indizes', () => {
  it('keine Tabellendurchsuchung bei den wichtigsten Abfragen', async () => {
    const { env } = await setup();
    const cases: Array<[string, string, unknown[]]> = [
      ['SELECT MAX(updated_at) FROM list_items WHERE list_id = ?', 'idx_items_list_upd', ['x']],
      ['SELECT id FROM recipes WHERE cookbook_id = ? AND source_url = ? AND title = ?', 'idx_recipes_source', ['x', 'y', 'z']],
      ['UPDATE meal_plan SET recipe_id = NULL WHERE recipe_id = ?', 'idx_meal_recipe', ['x']],
      ['SELECT * FROM meal_plan p WHERE p.day = ?', 'idx_meal_day', ['x']],
      ['SELECT id FROM stores WHERE user_id = ?', 'idx_stores_user', ['x']],
      ['DELETE FROM activity WHERE created_at < ?', 'idx_activity_time', [1]],
      ['DELETE FROM idempotency_keys WHERE created_at < ?', 'idx_idempotency_time', [1]],
      ['DELETE FROM photos WHERE r2 = 0 AND created_at < ?', 'idx_photos_cleanup', [1]],
      ['SELECT 1 FROM list_items WHERE photo_id = ?', 'idx_items_photo', ['x']],
      ['SELECT 1 FROM recipe_photos WHERE photo_id = ?', 'idx_recipe_photos_photo', ['x']],
      ['SELECT id FROM recipes WHERE owner_id = ? AND cookbook_id IS NULL', 'SEARCH recipes USING INDEX', ['x']],
    ];
    for (const [sql, index, params] of cases) {
      const p = plan(env, sql, ...params);
      expect(p, sql).toContain(index);
      expect(p, sql).not.toMatch(/SCAN (?!.*USING)/);
    }
  });
});

describe.skipIf(!hasSqlite)('ETag und 304', () => {
  let ctx: Awaited<ReturnType<typeof setup>>;
  beforeEach(async () => { ctx = await setup(); });

  it('Liste: unverändert = 304, nach Änderung oder Löschen neuer Stand', async () => {
    const { env, listId, app } = ctx;
    const get = (etag?: string) => app.request(`/api/lists/${listId}`, { headers: etag ? { 'if-none-match': etag } : {} }, env);
    await addItems(env, user, listId, [{ name: 'Milch' }, { name: 'Brot' }]);
    const r1 = await get();
    expect(r1.status).toBe(200);
    const etag = r1.headers.get('etag')!;
    expect(etag).toBeTruthy();
    const r2 = await get(etag);
    expect(r2.status).toBe(304);
    expect(await r2.text()).toBe('');
    await addItems(env, user, listId, [{ name: 'Käse' }]);
    const r3 = await get(etag);
    expect(r3.status).toBe(200);
    const etag3 = r3.headers.get('etag')!;
    expect(etag3).not.toBe(etag);
    const items = (await r3.json() as any).items;
    await deleteItem(env, user, listId, items[0].id);
    expect((await get(etag3)).status).toBe(200);
  });

  it('Liste: der 304-Weg liest nur wenige Zeilen', async () => {
    const { env, listId } = ctx;
    await addItems(env, user, listId, Array.from({ length: 40 }, (_, i) => ({ name: `Artikel ${i}` })));
    const seen: string[] = [];
    const spy = { ...env, DB: { prepare: (sql: string) => { seen.push(sql); return env.DB.prepare(sql); } } };
    await listVersion(spy as any, 'u1', listId);
    expect(seen.join(' ')).not.toMatch(/SELECT \* FROM list_items/);
    expect(plan(env, 'SELECT MAX(updated_at) FROM list_items WHERE list_id = ?', listId)).toContain('idx_items_list_upd');
  });

  it('Bibliothek: 304 bis zur nächsten schreibenden Anfrage', async () => {
    const { env, app } = ctx;
    const get = (etag?: string) => app.request('/api/recipes', { headers: etag ? { 'if-none-match': etag } : {} }, env);
    const r1 = await get();
    expect(r1.status).toBe(200);
    expect(r1.headers.get('cache-control')).toBe('private, no-cache');
    const etag = r1.headers.get('etag')!;
    expect((await get(etag)).status).toBe(304);
    await bumpLibraryRev(env);
    const r3 = await get(etag);
    expect(r3.status).toBe(200);
    expect(r3.headers.get('etag')).not.toBe(etag);
  });

  it('Bibliothek: welche Anfragen die Revision hochzählen', () => {
    expect(mayChangeLibrary('POST', '/api/recipes')).toBe(true);
    expect(mayChangeLibrary('PATCH', '/api/recipes/abc')).toBe(true);
    expect(mayChangeLibrary('POST', '/mcp')).toBe(true);
    expect(mayChangeLibrary('DELETE', '/api/invitations/x')).toBe(true);
    expect(mayChangeLibrary('GET', '/api/recipes')).toBe(false);
    expect(mayChangeLibrary('POST', '/api/lists/abc/items')).toBe(false);
    expect(mayChangeLibrary('PATCH', '/api/lists/abc')).toBe(false);
  });
});

describe.skipIf(!hasSqlite)('Einstellungen, Ratelimit, Zwischenspeicher', () => {
  it('Einstellungen werden zwischengespeichert und nach setSetting neu gelesen', async () => {
    const { env } = createEnv();
    await migrate(env.DB);
    let reads = 0;
    const real = env.DB.prepare.bind(env.DB);
    env.DB.prepare = (sql: string) => { if (/FROM settings/.test(sql) && /SELECT key, value/.test(sql)) reads++; return real(sql); };
    await getSettings(env); await getSettings(env); await getSettings(env);
    expect(reads).toBe(1);
    await setSetting(env, 'instance_name', 'Neu');
    expect((await getSettings(env)).instance_name).toBe('Neu');
    expect(reads).toBe(2);
    invalidateSettings(env);
  });

  it('Ratelimit: eine Anweisung, sperrt nach dem Limit und öffnet nach dem Fenster', async () => {
    const { env } = createEnv();
    await migrate(env.DB);
    await rateLimit(env, 'k', 2, 60_000);
    await rateLimit(env, 'k', 2, 60_000);
    await expect(rateLimit(env, 'k', 2, 60_000)).rejects.toMatchObject({ status: 429 });
    env.DB.raw.exec("UPDATE rate_limits SET reset_at = 1 WHERE key = 'k'");
    await rateLimit(env, 'k', 2, 60_000);
  });

  it('memo rechnet nur einmal je Datenbank und Schlüssel', async () => {
    const a = createEnv().env, b = createEnv().env;
    let n = 0;
    const f = async () => ++n;
    await memo(a, 'x', 60_000, f); await memo(a, 'x', 60_000, f);
    expect(n).toBe(1);
    await memo(b, 'x', 60_000, f);
    expect(n).toBe(2);
  });
});

describe.skipIf(!hasSqlite)('D1-Schutzschaltung', () => {
  it('zählt gelesene/geschriebene Zeilen aus meta und bucht gebündelt', async () => {
    const { env } = createEnv();
    await migrate(env.DB);
    const db = guardDb(env.DB);
    expect(guardDb(env.DB)).toBe(db); // stabile Instanz
    const g = guardOf(db)!;
    const real = env.DB.prepare.bind(env.DB);
    // meta-Angaben wie bei D1 vortäuschen
    env.DB.prepare = (sql: string) => { const s = real(sql); const wrap = (st: any): any => ({ bind: (...v: unknown[]) => wrap(st.bind(...v)), all: async () => ({ ...(await st.all()), meta: { rows_read: 100, rows_written: 0 } }), run: async () => ({ ...(await st.run()), meta: { rows_read: 1, rows_written: 3 } }) }); return wrap(s); };
    await db.prepare('SELECT 1 AS x').all();
    await db.prepare('SELECT 1 AS x').first();
    await db.prepare("INSERT INTO settings (key, value) VALUES ('t', '1')").run();
    const b = budgetsFrom({});
    expect(g.status(b)).toMatchObject({ read: 201, written: 3 });
    env.DB.prepare = real;
    await g.flush();
    await g.flush(); // nichts mehr offen
    const rows = (await env.DB.prepare("SELECT key, value FROM settings WHERE key LIKE 'rev_d1%' ORDER BY key").all()).results;
    expect(rows.map((r: any) => Number(r.value))).toEqual([201, 3]);
    expect((await getSettings(env)).rev_d1r).toBeUndefined();
  });

  it('Stufen: 70 % Sparmodus, 95 % kritisch, Budget 0 = aus', () => {
    const g = new D1Guard({} as any);
    const b = { read: 1000, write: 100 };
    g.add(690, 0); expect(g.status(b).mode).toBe('normal');
    g.add(10, 0); expect(g.status(b).mode).toBe('saver');
    g.add(250, 0); expect(g.status(b).mode).toBe('critical');
    const g2 = new D1Guard({} as any);
    g2.add(0, 80); expect(g2.status(b).level).toBe(1); // Schreib-Budget zählt auch
    g2.add(1e9, 1e9); expect(g2.status({ read: 0, write: 0 }).level).toBe(0);
  });

  it('übernimmt den gemeinsamen Tagesstand aus D1 und behält Ungebuchtes', async () => {
    const { env } = createEnv();
    await migrate(env.DB);
    const day = new Date().toISOString().slice(0, 10);
    env.DB.raw.exec(`INSERT INTO settings (key, value) VALUES ('rev_d1r:${day}', '3000000'), ('rev_d1w:${day}', '10')`);
    const g = new D1Guard(env.DB);
    g.add(5, 1);
    await g.refresh(true);
    expect(g.status({ read: 4_000_000, write: 80_000 })).toMatchObject({ read: 3_000_005, written: 11, level: 1 });
  });

  it('Regeln je Stufe', () => {
    expect(blockedAt(0, 'GET', '/api/stats')).toBeNull();
    expect(blockedAt(1, 'GET', '/api/stats')).toMatch(/pausiert/);
    expect(blockedAt(1, 'GET', '/api/repurchase')).toBeTruthy();
    expect(blockedAt(1, 'POST', '/api/recipes/bulk')).toBeTruthy();
    expect(blockedAt(1, 'GET', '/api/recipe-feeds')).toBeTruthy();
    expect(blockedAt(1, 'GET', '/api/admin/stats')).toBeTruthy();
    expect(blockedAt(1, 'GET', '/api/lists/abc')).toBeNull();
    expect(blockedAt(1, 'POST', '/api/lists/abc/items')).toBeNull();
    expect(blockedAt(2, 'GET', '/api/lists/abc')).toBeNull();
    expect(blockedAt(2, 'GET', '/api/recipes')).toBeNull();
    expect(blockedAt(2, 'POST', '/api/lists/abc/items')).toBeNull();
    expect(blockedAt(2, 'GET', '/api/me')).toBeNull();
    expect(blockedAt(2, 'POST', '/api/auth/login')).toBeNull();
    expect(blockedAt(2, 'GET', '/api/admin/d1')).toBeNull();
    expect(blockedAt(2, 'GET', '/')).toBeNull();
    expect(blockedAt(2, 'POST', '/api/recipes')).toMatch(/Tageslimit fast erreicht/);
    expect(blockedAt(2, 'GET', '/api/mealplan/calendar.ics')).toBeTruthy();
    expect(blockedAt(2, 'POST', '/mcp')).toBeTruthy();
    expect(blockedAt(2, 'GET', '/api/stats')).toBeTruthy();
  });
});

describe.skipIf(!hasSqlite)('Fotos nach R2 verschieben (Admin)', () => {
  it('verschiebt batchweise und idempotent, ohne Bucket 409', async () => {
    const { env } = createEnv();
    await migrate(env.DB);
    await env.DB.prepare("INSERT INTO users (id, email, name, password_hash, role, created_at) VALUES ('u1', 'a@example.org', 'Ada', 'x', 'admin', 0)").run();
    for (const id of ['p1', 'p2', 'p3']) await env.DB.prepare("INSERT INTO photos (id, user_id, mime, data, r2, created_at) VALUES (?, 'u1', 'image/png', ?, 0, 1)").bind(id, btoa('bytes-' + id)).run();
    const app = new Hono<any>();
    app.use('*', async (c, next) => { c.set('auth', { user, via: 'session', csrf: 'x', scopes: ['read', 'write', 'admin'] }); await next(); });
    app.onError((e: any, c) => c.json({ error: e.code }, e.status ?? 500));
    app.route('/api/admin', adminRoutes);
    const post = (limit: number) => app.request(`/api/admin/photos/migrate-r2?limit=${limit}`, { method: 'POST' }, env);
    expect((await post(2)).status).toBe(409);
    const store = new Map<string, Uint8Array>();
    env.PHOTOS = { put: async (k: string, v: Uint8Array) => { store.set(k, v); } };
    const r1 = await (await post(2)).json() as any;
    expect(r1).toMatchObject({ migrated: 2, failed: 0, done: false });
    const r2 = await (await post(2)).json() as any;
    expect(r2).toMatchObject({ migrated: 1, done: true });
    expect(new TextDecoder().decode(store.get('photos/p3')!)).toBe('bytes-p3');
    expect(await (await post(2)).json()).toMatchObject({ migrated: 0, done: true });
    const row = await env.DB.prepare("SELECT data, r2 FROM photos WHERE id = 'p1'").first();
    expect(row).toEqual({ data: null, r2: 1 });
  });
});
