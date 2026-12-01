import { describe, it, expect, beforeEach } from 'vitest';
import { createEnv, hasSqlite } from '../support/d1';
import { migrate, MIGRATIONS } from '../../worker/schema';
import { addItems, createList, listDetail, setItemStatus } from '../../worker/lists';
import { learnedSectionOrder, pairsForPurchase, TRIP_MS } from '../../shared/storeorder';
import worker from '../../worker/index';

const user = { id: 'u1', email: 'a@example.org', name: 'Ada', role: 'admin', lang: 'de', theme: 'system', email_verified: 1, notify_push: 0, notify_digest: 0, default_list_id: null, created_at: 0 } as const;

describe('Laden-Reihenfolge lernen: Regeln', () => {
  it('zählt jeden Bereich pro Einkauf nur einmal', () => {
    expect(pairsForPurchase([], 'dairy')).toEqual([]);
    expect(pairsForPurchase(['produce', 'produce', 'bakery'], 'dairy')).toEqual([{ before: 'produce', after: 'dairy' }, { before: 'bakery', after: 'dairy' }]);
    expect(pairsForPurchase(['produce', 'dairy'], 'dairy')).toEqual([]);
    expect(pairsForPurchase([null], null)).toEqual([]);
  });

  it('sortiert gelernte Bereiche um und lässt unbekannte an ihrem Platz', () => {
    const base = ['produce', 'bakery', 'drinks', 'dairy', 'other'];
    const pairs = [
      { before: 'dairy', after: 'produce', n: 3 },
      { before: 'dairy', after: 'bakery', n: 2 },
      { before: 'produce', after: 'bakery', n: 2 },
    ];
    // drinks (unbekannt) bleibt auf Platz 3
    expect(learnedSectionOrder(base, pairs)).toEqual(['dairy', 'produce', 'drinks', 'bakery', 'other']);
  });

  it('ändert nichts bei zu wenigen Beobachtungen und bleibt ohne Doppel', () => {
    const base = ['produce', 'dairy', 'other', 'other'];
    expect(learnedSectionOrder(base, [{ before: 'dairy', after: 'produce', n: 1 }])).toEqual(['produce', 'dairy', 'other']);
    const out = learnedSectionOrder(['produce', 'other'], [{ before: 'frozen', after: 'produce', n: 4 }]);
    expect(out).toEqual(['frozen', 'produce', 'other']);
    expect(new Set(out).size).toBe(out.length);
  });
});

describe.skipIf(!hasSqlite)('Laden-Reihenfolge lernen (Server)', () => {
  let env: any;
  let listId: string;
  beforeEach(async () => {
    ({ env } = createEnv());
    await migrate(env.DB);
    await env.DB.prepare("INSERT INTO users (id, email, name, password_hash, role, created_at) VALUES ('u1', 'a@example.org', 'Ada', 'x', 'admin', 0)").run();
    listId = await createList(env, { ...user }, { name: 'Einkauf' });
    await env.DB.prepare("INSERT INTO stores (id, user_id, name, section_order, created_at) VALUES ('s1', 'u1', 'Markt', '[]', 0)").run();
    await env.DB.prepare("UPDATE lists SET store_id = 's1' WHERE id = ?").bind(listId).run();
  });

  async function shop(names: Array<[string, string]>) {
    const items = await addItems(env, user, listId, names.map(([name, category]) => ({ name, category })));
    for (const [name] of names) await setItemStatus(env, user, listId, items.find((i) => i.name === name)!.id, 'done');
  }

  it('lernt aus der Abhak-Reihenfolge und liefert die Bereiche in Laden-Reihenfolge', async () => {
    await shop([['Joghurt', 'dairy'], ['Käse', 'dairy'], ['Brot', 'bakery'], ['Äpfel', 'produce']]);
    // zweiter Einkauf (neuer Einkauf: alte Käufe außerhalb des Zeitfensters)
    await env.DB.prepare('UPDATE purchases SET purchased_at = purchased_at - ?').bind(TRIP_MS + 1000).run();
    await shop([['Milch', 'dairy'], ['Brötchen', 'bakery'], ['Bananen', 'produce']]);
    const pairs = await env.DB.prepare("SELECT before_cat, after_cat, n FROM store_category_pairs WHERE store_id = 's1' ORDER BY before_cat, after_cat").all();
    expect(pairs.results).toEqual([
      { before_cat: 'bakery', after_cat: 'produce', n: 2 },
      { before_cat: 'dairy', after_cat: 'bakery', n: 2 },
      { before_cat: 'dairy', after_cat: 'produce', n: 2 },
    ]);
    const d = await listDetail(env, user.id, listId);
    const order = d.list.store!.sectionOrder.filter((c) => ['dairy', 'bakery', 'produce'].includes(c));
    expect(order).toEqual(['dairy', 'bakery', 'produce']);
    expect(d.list.store!.observations).toBe(6);
    const p = await env.DB.prepare("SELECT COUNT(*) AS n FROM purchases WHERE store_id = 's1'").first();
    expect(p.n).toBe(7);
  });

  it('lernt nicht bei „Einkauf erledigt“ (learn: false) und nicht, wenn Lernen aus ist', async () => {
    const items = await addItems(env, user, listId, [{ name: 'Milch', category: 'dairy' }, { name: 'Brot', category: 'bakery' }]);
    for (const it of items) await setItemStatus(env, user, listId, it.id, 'done', { learn: false });
    await env.DB.prepare("UPDATE stores SET learn = 0 WHERE id = 's1'").run();
    await shop([['Käse', 'dairy'], ['Äpfel', 'produce']]);
    const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM store_category_pairs').first();
    expect(n.n).toBe(0);
  });

  it('setzt das Gelernte zurück, wenn man die Reihenfolge selbst ändert (API)', async () => {
    await shop([['Milch', 'dairy'], ['Brot', 'bakery']]);
    await env.DB.prepare("INSERT INTO sessions (id, user_id, csrf, created_at, expires_at) VALUES (?, 'u1', 'c', 0, ?)").bind(await (await import('../../worker/util')).sha256('sess'), Date.now() + 1e7).run();
    const call = (path: string, init: RequestInit = {}) => worker.fetch(new Request(`https://kiepe.example${path}`, { ...init, headers: { cookie: 'kiepe_session=sess', 'x-csrf-token': 'c', 'content-type': 'application/json', ...(init.headers ?? {}) } }), env, { waitUntil() {}, passThroughOnException() {} } as any);
    let r = await call('/api/stores');
    let s = (await r.json() as any).stores[0];
    expect(s.observations).toBe(1);
    expect(s.learn).toBe(true);
    await call('/api/stores/s1', { method: 'PATCH', body: JSON.stringify({ sectionOrder: ['bakery', 'dairy'] }) });
    r = await call('/api/stores');
    s = (await r.json() as any).stores[0];
    expect(s.observations).toBe(0);
    expect(s.sectionOrder).toEqual(['bakery', 'dairy']);
    await call('/api/stores/s1', { method: 'PATCH', body: JSON.stringify({ learn: false }) });
    expect((await (await call('/api/stores')).json() as any).stores[0].learn).toBe(false);
  });

  it('Selbst-Migration erkennt 0003 und läuft idempotent', async () => {
    const m = MIGRATIONS.find((x) => x.name.startsWith('0003'))!;
    expect(await m.applied(env.DB)).toBe(true);
    expect(await migrate(env.DB)).toEqual([]);
  });
});
