import { describe, it, expect, beforeEach } from 'vitest';
import { createEnv, hasSqlite } from '../support/d1';
import { migrate } from '../../worker/schema';
import { addItems, createList } from '../../worker/lists';
import { createGuestLink, guestAllows, guestExpiresAt } from '../../worker/guest';
import worker from '../../worker/index';

const user = { id: 'u1', email: 'a@example.org', name: 'Ada', role: 'admin', lang: 'de', theme: 'system', email_verified: 1, notify_push: 0, notify_digest: 0, default_list_id: null, created_at: 0 } as const;
const ctx = { waitUntil: () => undefined, passThroughOnException: () => undefined } as any;

async function setup() {
  const { env, broadcasts } = createEnv();
  await migrate(env.DB);
  await env.DB.prepare("INSERT INTO users (id, email, name, password_hash, role, created_at) VALUES ('u1', 'a@example.org', 'Ada', 'x', 'admin', 0)").run();
  const listId = await createList(env, { ...user }, { name: 'Einkauf' });
  await addItems(env, user, listId, [{ name: 'Milch', spec: '1 l' }, { name: 'Brot' }]);
  const call = (path: string, init: RequestInit & { token?: string } = {}) => {
    const headers = new Headers(init.headers);
    if (init.token) headers.set('x-guest-token', init.token);
    if (init.body) headers.set('content-type', 'application/json');
    return worker.fetch(new Request(`https://kiepe.example${path}`, { ...init, headers }), env, ctx);
  };
  return { env, broadcasts, listId, call };
}

describe('Gast-Links: Regeln', () => {
  it('ordnet Rechte und Ablaufzeiten zu', () => {
    expect(guestAllows('check', 'read')).toBe(true);
    expect(guestAllows('check', 'edit')).toBe(false);
    expect(guestAllows('edit', 'check')).toBe(true);
    expect(guestExpiresAt('24h', 1000)).toBe(1000 + 864e5);
    expect(guestExpiresAt('never', 1000)).toBeNull();
  });
});

describe.skipIf(!hasSqlite)('Gast-Links: API', () => {
  let s: Awaited<ReturnType<typeof setup>>;
  beforeEach(async () => { s = await setup(); });

  it('speichert nur den Hash und öffnet die Liste ohne Konto', async () => {
    const { token } = await createGuestLink(s.env, s.listId, 'u1', { permission: 'check', expiry: '7d', label: 'Oma' });
    const stored = await s.env.DB.prepare('SELECT token_hash FROM guest_links').first();
    expect(stored.token_hash).not.toContain(token);
    const r = await s.call('/api/guest', { token });
    expect(r.status).toBe(200);
    const body: any = await r.json();
    expect(body.list.name).toBe('Einkauf');
    expect(body.items.map((i: any) => i.name).sort()).toEqual(['Brot', 'Milch']);
    expect(body.items.every((i: any) => i.addedBy === null)).toBe(true); // keine Konto-IDs für Gäste
  });

  it('erlaubt mit "abhaken" das Abhaken, aber kein Hinzufügen', async () => {
    const { token } = await createGuestLink(s.env, s.listId, 'u1', { permission: 'check', expiry: '24h' });
    const list: any = await (await s.call('/api/guest', { token })).json();
    const milk = list.items.find((i: any) => i.name === 'Milch');
    const ok = await s.call(`/api/guest/items/${milk.id}/status`, { method: 'POST', token, body: JSON.stringify({ status: 'done' }) });
    expect(ok.status).toBe(200);
    expect(s.broadcasts.at(-1)).toMatchObject({ type: 'changed' });
    const denied = await s.call('/api/guest/items', { method: 'POST', token, body: JSON.stringify({ items: [{ name: 'Eier' }] }) });
    expect(denied.status).toBe(403);
    const activity = await s.env.DB.prepare("SELECT payload FROM activity WHERE type = 'item_done'").first();
    expect(JSON.parse(activity.payload).guest).toBeTruthy();
  });

  it('nur ansehen: kein Abhaken', async () => {
    const { token } = await createGuestLink(s.env, s.listId, 'u1', { permission: 'read', expiry: 'never' });
    const list: any = await (await s.call('/api/guest', { token })).json();
    const r = await s.call(`/api/guest/items/${list.items[0].id}/status`, { method: 'POST', token, body: JSON.stringify({ status: 'done' }) });
    expect(r.status).toBe(403);
  });

  it('bearbeiten: hinzufügen ohne Doppel, auch mit Wiederholung', async () => {
    const { token } = await createGuestLink(s.env, s.listId, 'u1', { permission: 'edit', expiry: '7d' });
    const send = () => s.call('/api/guest/items', { method: 'POST', token, headers: { 'idempotency-key': 'g1' }, body: JSON.stringify({ items: [{ name: 'milch' }, { name: 'Eier' }] }) });
    expect((await send()).status).toBe(200);
    expect((await send()).status).toBe(200);
    const n = await s.env.DB.prepare('SELECT COUNT(*) AS n FROM list_items WHERE list_id = ?').bind(s.listId).first();
    expect(n.n).toBe(3);
  });

  it('widerrufene und abgelaufene Links funktionieren nicht mehr', async () => {
    const a = await createGuestLink(s.env, s.listId, 'u1', { permission: 'check', expiry: '24h' });
    await s.env.DB.prepare('UPDATE guest_links SET revoked = 1 WHERE id = ?').bind(a.id).run();
    expect((await s.call('/api/guest', { token: a.token })).status).toBe(410);
    const b = await createGuestLink(s.env, s.listId, 'u1', { permission: 'check', expiry: '24h' });
    await s.env.DB.prepare('UPDATE guest_links SET expires_at = 1 WHERE id = ?').bind(b.id).run();
    expect((await s.call('/api/guest', { token: b.token })).status).toBe(410);
    expect((await s.call('/api/guest', { token: 'kg_falsch' })).status).toBe(404);
  });

  it('ein Gast-Token gibt keinen Zugriff auf die normale API', async () => {
    const { token } = await createGuestLink(s.env, s.listId, 'u1', { permission: 'edit', expiry: '7d' });
    const r = await s.call(`/api/lists/${s.listId}`, { headers: { authorization: `Bearer ${token}` } });
    expect(r.status).toBe(401);
  });
});

describe.skipIf(!hasSqlite)('Impressum und Datenschutz', () => {
  it('sind öffentlich abrufbar und unsichere Links werden verworfen', async () => {
    const s = await setup();
    const { setSetting } = await import('../../worker/db');
    await setSetting(s.env, 'imprint_mode', 'markdown');
    await setSetting(s.env, 'imprint_md', '# Impressum\nMax Muster');
    await setSetting(s.env, 'privacy_mode', 'url');
    await setSetting(s.env, 'privacy_url', 'javascript:alert(1)');
    const imp: any = await (await s.call('/api/legal/imprint')).json();
    expect(imp).toMatchObject({ mode: 'markdown', markdown: '# Impressum\nMax Muster' });
    const inst: any = await (await s.call('/api/instance')).json();
    expect(inst.legal).toEqual({ imprint: { mode: 'markdown', url: null }, privacy: { mode: 'off', url: null } });
    expect((await s.call('/api/legal/foo')).status).toBe(404);
  });
});

describe.skipIf(!hasSqlite)('Gast-Ansicht: ETag und 304', () => {
  it('antwortet bei unverändertem Stand mit 304 und liest dafür keine Artikelzeilen', async () => {
    const s = await setup();
    const { token } = await createGuestLink(s.env, s.listId, 'u1', { permission: 'check', expiry: '7d' });
    const first = await s.call('/api/guest', { token });
    expect(first.status).toBe(200);
    const etag = first.headers.get('etag');
    expect(etag).toBeTruthy();
    // unverändert: 304 ohne Inhalt, und die Artikel-Abfrage entfällt
    const seen: string[] = [];
    const spy = { ...s.env, DB: { prepare: (sql: string) => { seen.push(sql); return s.env.DB.prepare(sql); }, batch: s.env.DB.batch.bind(s.env.DB) } };
    const again = await worker.fetch(new Request('https://kiepe.example/api/guest', { headers: { 'x-guest-token': token, 'if-none-match': etag! } }), spy as any, ctx);
    expect(again.status).toBe(304);
    expect(await again.text()).toBe('');
    expect(seen.some((q) => /SELECT \* FROM list_items/.test(q))).toBe(false);
    // Abhaken ändert den Stand: neuer ETag, wieder 200
    const body: any = await (await s.call('/api/guest', { token })).json();
    const milk = body.items.find((i: any) => i.name === 'Milch');
    await s.call(`/api/guest/items/${milk.id}/status`, { method: 'POST', token, body: JSON.stringify({ status: 'done' }) });
    const changed = await worker.fetch(new Request('https://kiepe.example/api/guest', { headers: { 'x-guest-token': token, 'if-none-match': etag! } }), s.env, ctx);
    expect(changed.status).toBe(200);
    expect(changed.headers.get('etag')).not.toBe(etag);
    // ungültiges Token bleibt 404, auch mit ETag
    const bad = await worker.fetch(new Request('https://kiepe.example/api/guest', { headers: { 'x-guest-token': 'kg_' + 'x'.repeat(32), 'if-none-match': etag! } }), s.env, ctx);
    expect(bad.status).toBe(404);
  });
});
