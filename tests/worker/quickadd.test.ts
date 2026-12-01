import { describe, it, expect, beforeEach } from 'vitest';
import { createEnv, hasSqlite } from '../support/d1';
import { migrate } from '../../worker/schema';
import { createList, listDetail } from '../../worker/lists';
import { sha256 } from '../../worker/util';
import { collectEntries, quickAddMessage, resolveListRef } from '../../shared/quickadd';
import worker from '../../worker/index';

const user = { id: 'u1', email: 'a@example.org', name: 'Ada', role: 'admin', lang: 'de', theme: 'system', email_verified: 1, notify_push: 0, notify_digest: 0, default_list_id: null, created_at: 0 } as const;
const ctx = { waitUntil: () => undefined, passThroughOnException: () => undefined } as any;

describe('Siri/Kurzbefehle: Regeln', () => {
  const lists = [
    { id: 'a1', name: 'Wocheneinkauf', kind: 'shopping', role: 'owner' },
    { id: 'b2', name: 'Drogerie', kind: 'shopping', role: 'editor' },
    { id: 'c3', name: 'Getränke', kind: 'shopping', role: 'viewer' },
  ];
  it('findet Listen per ID, Name (egal wie geschrieben) oder Anfang des Namens', () => {
    expect(resolveListRef(lists, 'b2')?.id).toBe('b2');
    expect(resolveListRef(lists, 'drogerie')?.id).toBe('b2');
    expect(resolveListRef(lists, 'Woche')?.id).toBe('a1');
    expect(resolveListRef(lists, 'gibtsnicht')).toBeNull();
  });
  it('nimmt ohne Angabe die Standardliste, nie eine Liste nur zum Lesen', () => {
    expect(resolveListRef(lists, '', 'b2')?.id).toBe('b2');
    expect(resolveListRef(lists, null)?.id).toBe('a1');
    expect(resolveListRef(lists, 'Getränke')).toBeNull();
  });
  it('sammelt Einträge aus item, items und text', () => {
    expect(collectEntries({ item: ['Milch', ' '], items: 'Brot', text: '2 kg Äpfel' })).toBe('Brot\nMilch\n2 kg Äpfel');
    expect(collectEntries({})).toBe('');
  });
  it('formuliert eine Antwort für Siri', () => {
    expect(quickAddMessage(['Milch'], 'Einkauf', 'de')).toBe('Milch steht jetzt auf „Einkauf“.');
    expect(quickAddMessage(['Milch', 'Brot', 'Eier'], 'Einkauf', 'de')).toBe('Milch, Brot und Eier stehen jetzt auf „Einkauf“.');
    expect(quickAddMessage(['milk'], 'Groceries', 'en')).toBe('Added milk to “Groceries”.');
  });
});

describe.skipIf(!hasSqlite)('Siri/Kurzbefehle: POST /api/add', () => {
  let env: any;
  let listId: string;
  const token = 'kp_testtoken1234567890';
  const call = (path: string, init: RequestInit = {}, auth = token) => {
    const headers = new Headers(init.headers);
    if (auth) headers.set('authorization', `Bearer ${auth}`);
    return worker.fetch(new Request(`https://kiepe.example${path}`, { ...init, headers }), env, ctx);
  };
  beforeEach(async () => {
    ({ env } = createEnv());
    await migrate(env.DB);
    await env.DB.prepare("INSERT INTO users (id, email, name, password_hash, role, created_at) VALUES ('u1', 'a@example.org', 'Ada', 'x', 'admin', 0)").run();
    listId = await createList(env, { ...user }, { name: 'Einkauf' });
    await createList(env, { ...user, default_list_id: listId }, { name: 'Baumarkt' });
    await env.DB.prepare("INSERT INTO api_tokens (id, user_id, name, token_hash, prefix, scopes, created_at) VALUES ('t1', 'u1', 'Siri', ?, 'kp_test', 'read,write', 0)").bind(await sha256(token)).run();
  });

  it('fügt Freitext per Listenname hinzu und antwortet als Text', async () => {
    const r = await call('/api/add?format=text', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ list: 'einkauf', text: '2 kg Äpfel, Milch und Brot' }) });
    expect(r.status).toBe(200);
    expect(await r.text()).toMatch(/stehen jetzt auf „Einkauf“/);
    const d = await listDetail(env, 'u1', listId);
    expect(d.items.map((i) => i.name).sort()).toEqual(['Brot', 'Milch', 'Äpfel'].sort());
    expect(d.items.find((i) => i.name === 'Äpfel')?.spec).toBe('2 kg');
  });

  it('nimmt ohne Liste die Standardliste und versteht Formulare und Query-Parameter', async () => {
    let r = await call('/api/add?item=Nägel&item=Schrauben&list=Baumarkt', { method: 'POST' });
    const j = await r.json() as any;
    expect(j.list.name).toBe('Baumarkt');
    expect(j.added).toHaveLength(2);
    r = await call('/api/add', { method: 'POST', body: new URLSearchParams({ text: 'Käse' }) });
    expect((await r.json() as any).list.id).toBe(listId);
  });

  it('fügt bei Wiederholung mit gleichem Idempotency-Key nichts doppelt hinzu und meldet Fehler sauber', async () => {
    const init = () => ({ method: 'POST', headers: { 'content-type': 'application/json', 'idempotency-key': 'siri-1' }, body: JSON.stringify({ text: 'Milch' }) });
    await call('/api/add', init());
    await call('/api/add', init());
    expect((await listDetail(env, 'u1', listId)).items).toHaveLength(1);
    expect((await call('/api/add', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ list: 'Nirgendwo', text: 'x' }) })).status).toBe(404);
    expect((await call('/api/add', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).status).toBe(400);
    expect((await call('/api/add', { method: 'POST', body: '{}' }, '')).status).toBe(401);
  });
});
