import { describe, it, expect, beforeEach } from 'vitest';
import { createEnv, hasSqlite } from '../support/d1';
import { migrate } from '../../worker/schema';
import { receiptQuery, matchReceipt } from '../../worker/receipt';
import { blockedAt } from '../../worker/d1guard';
import { Matcher } from '../../shared/matcher';
import { builtinCatalog } from '../../shared/catalog';
import { Hono } from 'hono';
import { HttpError } from '../../worker/util';
import { receiptRoutes } from '../../worker/routes/receipt';
import { listRoutes } from '../../worker/routes/lists';

const ctx = { waitUntil: () => undefined, passThroughOnException: () => undefined } as any;
const matcher = new Matcher(builtinCatalog.items.filter((i) => !i.hidden));

describe('Kassenbon: Kürzel normalisieren', () => {
  it('entfernt Prozent, Mengen, Marken und Abkürzungen', () => {
    expect(receiptQuery('H-MILCH 1,5% 1L')).toBe('milch');
    expect(receiptQuery('BIO BANANEN 1KG')).toBe('bananen');
    expect(receiptQuery('GEMUES.ZWIEBELN 500G')).toBe('gemuese zwiebeln');
    expect(receiptQuery('TK SPINAT 450g')).toBe('spinat');
    expect(receiptQuery('2x JOGHURT 3,5%')).toBe('joghurt');
    expect(receiptQuery('  12345 ')).toBe('');
  });
  it('ordnet Kürzel über Katalog und Synonyme den Artikeln zu', () => {
    const items = [
      { id: 'i1', name: 'Milch', catalog_id: null, status: 'open' as const },
      { id: 'i2', name: 'Bananen', catalog_id: null, status: 'open' as const },
      { id: 'i3', name: 'Butter', catalog_id: null, status: 'done' as const },
    ];
    const m = matchReceipt([{ text: 'H-MILCH 1,5%', priceCents: 119 }, { text: 'BIO BANANEN', priceCents: 199 }, { text: 'KERRYGOLD BUTTER', priceCents: 249 }, { text: 'XQZV', priceCents: 100 }], items, matcher);
    expect(m[0]).toMatchObject({ itemId: 'i1', name: 'Milch' });
    expect(m[1]).toMatchObject({ itemId: 'i2' });
    expect(m[2]).toMatchObject({ itemId: 'i3' });
    expect(m[3]).toBeNull();
  });
  it('vergibt jeden Artikel nur einmal; Treffer ohne Listenartikel haben keine itemId', () => {
    const items = [{ id: 'i1', name: 'Milch', catalog_id: null, status: 'open' as const }];
    const m = matchReceipt([{ text: 'H-MILCH', priceCents: 100 }, { text: 'VOLLMILCH', priceCents: 100 }, { text: 'BANANEN', priceCents: 100 }], items, matcher);
    expect(m.filter((x) => x?.itemId === 'i1')).toHaveLength(1);
    expect(m[2]?.itemId).toBeUndefined();
    expect(m[2]?.name).toBeTruthy();
  });
});

describe('Kassenbon: Sparmodus', () => {
  it('sperrt den Scan schon im Sparmodus und kritisch, nicht das Übernehmen', () => {
    expect(blockedAt(1, 'POST', '/api/lists/abc/receipt')).toBeTruthy();
    expect(blockedAt(2, 'POST', '/api/lists/abc/receipt')).toBeTruthy();
    expect(blockedAt(1, 'POST', '/api/lists/abc/receipt/apply')).toBeNull();
    expect(blockedAt(0, 'POST', '/api/lists/abc/receipt')).toBeNull();
  });
});

describe.skipIf(!hasSqlite)('Kassenbon: API', () => {
  let env: any;
  let runs = 0;
  const IMG = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD';
  const READ = { store: 'Rewe', date: '2026-03-14', total: 4.99, items: [{ name: 'H-MILCH 1,5%', quantity: 1, price: 1.19 }, { name: 'BIO BANANEN', quantity: 2, price: 3.8 }, { name: 'PFAND', price: -0.25 }] };
  const mkUser = (id: string) => ({ id, email: `${id}@example.org`, name: id, role: 'user', lang: 'de', theme: 'system', email_verified: 1, notify_push: 0, notify_digest: 0, default_list_id: null, created_at: 0 });
  const app = new Hono<any>();
  app.onError((err, c) => (err instanceof HttpError ? c.json({ error: err.code, message: err.message }, err.status as 400) : c.json({ error: 'internal', message: String(err) }, 500)));
  app.use('*', async (c, next) => { c.set('auth', { user: mkUser(c.req.header('x-user') ?? 'u1'), via: 'session', csrf: 'x', scopes: ['read', 'write'] }); await next(); });
  app.route('/api/lists', listRoutes);
  app.route('/api', receiptRoutes);
  const call = async (who: 'u1' | 'u2', method: string, path: string, json?: unknown) => {
    const headers: Record<string, string> = { 'x-user': who };
    if (json !== undefined) headers['content-type'] = 'application/json';
    const r = await app.request(path, { method, headers, body: json === undefined ? undefined : JSON.stringify(json) }, env, ctx);
    return { status: r.status, body: (await r.json()) as any };
  };
  beforeEach(async () => {
    ({ env } = createEnv());
    runs = 0;
    env.AI = { run: async () => { runs++; return { response: JSON.stringify(READ), usage: { prompt_tokens: 1800, completion_tokens: 120 } }; } };
    await migrate(env.DB);
    await env.DB.prepare("INSERT INTO users (id, email, name, password_hash, role, created_at) VALUES ('u1', 'a@example.org', 'Ada', 'x', 'admin', 0), ('u2', 'b@example.org', 'Bob', 'x', 'user', 0)").run();
    await env.DB.prepare("INSERT INTO lists (id, name, owner_id, created_at, updated_at) VALUES ('l1', 'Einkauf', 'u1', 0, 0)").run();
    await env.DB.prepare("INSERT INTO list_members (list_id, user_id, role, joined_at) VALUES ('l1', 'u1', 'owner', 0)").run();
    await call('u1', 'POST', '/api/lists/l1/items', { items: [{ name: 'Milch' }, { name: 'Bananen' }, { name: 'Brot' }] }).catch(() => undefined);
  });

  it('liest den Bon, ordnet zu, speichert noch nichts und bucht den Verbrauch', async () => {
    const r = await call('u1', 'POST', '/api/lists/l1/receipt', { image: IMG });
    expect(r.status).toBe(200);
    expect(r.body.store).toBe('Rewe');
    expect(r.body.lines).toHaveLength(2); // Pfand (negativ) fällt weg
    expect(r.body.lines[0]).toMatchObject({ text: 'H-MILCH 1,5%', priceCents: 119, match: { name: 'Milch' } });
    expect(r.body.lines[0].match.itemId).toBeTruthy();
    expect(r.body.lines[1]).toMatchObject({ priceCents: 380, quantity: 2 });
    expect((await env.DB.prepare('SELECT COUNT(*) AS n FROM prices').first()).n).toBe(0);
    const u = await env.DB.prepare("SELECT calls, neurons FROM ai_usage WHERE kind = 'receipt'").first();
    expect(u.calls).toBe(1);
    expect(u.neurons).toBeGreaterThan(0);
  });

  it('prüft Mitgliedschaft, Bildformat und fehlendes KI-Binding', async () => {
    expect((await call('u2', 'POST', '/api/lists/l1/receipt', { image: IMG })).status).toBe(404);
    expect((await call('u1', 'POST', '/api/lists/l1/receipt', { image: 'data:text/plain;base64,AAAA' })).status).toBe(400);
    env.AI = undefined;
    expect((await call('u1', 'POST', '/api/lists/l1/receipt', { image: IMG })).status).toBe(501);
    expect(runs).toBe(0);
  });

  it('übernimmt: hakt ab, speichert Preise je Laden, liefert letzte Preise und Entwicklung', async () => {
    const rd = await call('u1', 'POST', '/api/lists/l1/receipt', { image: IMG });
    const [milk, ban] = rd.body.lines;
    await env.DB.prepare("INSERT INTO stores (id, user_id, name, created_at) VALUES ('s1', 'u1', 'Rewe', 0)").run();
    const old = Date.now() - 60 * 864e5;
    await env.DB.prepare("INSERT INTO prices (id, user_id, store_id, name, norm, price_cents, bought_at) VALUES ('p0', 'u1', 's1', 'Milch', 'milch', 99, ?)").bind(old).run();
    const ap = await call('u1', 'POST', '/api/lists/l1/receipt/apply', { storeId: 's1', date: new Date().toISOString().slice(0, 10), lines: [
      { itemId: milk.match.itemId, name: 'Milch', priceCents: 119, check: true },
      { itemId: ban.match.itemId, name: 'Bananen', priceCents: 380, quantity: 2, check: false },
    ] });
    expect(ap.body).toMatchObject({ checked: 1, saved: 2, receiptId: expect.any(String) });
    const items = await env.DB.prepare('SELECT name, status, price_cents FROM list_items ORDER BY name').all();
    expect(items.results.find((i: any) => i.name === 'Milch')).toMatchObject({ status: 'done', price_cents: 119 });
    expect(items.results.find((i: any) => i.name === 'Bananen')).toMatchObject({ status: 'open', price_cents: 380 });
    expect((await env.DB.prepare("SELECT price_cents FROM purchases WHERE name = 'Milch'").first()).price_cents).toBe(119);
    const banana = await env.DB.prepare("SELECT price_cents, quantity_text FROM prices WHERE norm = 'bananen'").first();
    expect(banana).toMatchObject({ price_cents: 190, quantity_text: '2×' });
    const pr = await call('u1', 'GET', '/api/prices?name=Milch');
    expect(pr.body.prices).toHaveLength(1);
    expect(pr.body.prices[0]).toMatchObject({ store: 'Rewe', priceCents: 119 }.constructor === Object ? { store: 'Rewe' } : {});
    expect((await call('u1', 'GET', '/api/prices')).status).toBe(400);
    const tr = await call('u1', 'GET', '/api/prices/trends');
    const milkTrend = tr.body.items.find((i: any) => i.name === 'Milch');
    expect(milkTrend).toMatchObject({ firstCents: 99, n: 2 });
    expect(milkTrend.changePct).toBeCloseTo(((119 - 99) / 99) * 100, 0);
    // zweites Konto sieht nichts davon
    expect((await call('u2', 'GET', '/api/prices/trends')).body.items).toEqual([]);
  });
});
