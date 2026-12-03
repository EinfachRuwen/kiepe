import { describe, it, expect, beforeEach } from 'vitest';
import { createEnv, hasSqlite } from '../support/d1';
import { migrate } from '../../worker/schema';
import { createList } from '../../worker/lists';
import { sha256 } from '../../worker/util';
import worker from '../../worker/index';

const ctx = { waitUntil: () => undefined, passThroughOnException: () => undefined } as any;

describe.skipIf(!hasSqlite)('GET /api/today', () => {
  let env: any;
  const tok = 'kp_ada_token_123456789';
  const call = async (path: string) => {
    const r = await worker.fetch(new Request(`https://kiepe.example${path}`, { headers: { authorization: `Bearer ${tok}` } }), env, ctx);
    return { status: r.status, body: (await r.json()) as any };
  };
  beforeEach(async () => {
    ({ env } = createEnv());
    await migrate(env.DB);
    await env.DB.prepare("INSERT INTO users (id, email, name, password_hash, role, created_at) VALUES ('u1', 'a@example.org', 'Ada', 'x', 'admin', 0), ('u2', 'b@example.org', 'Lea', 'x', 'user', 0)").run();
    await env.DB.prepare("INSERT INTO api_tokens (id, user_id, name, token_hash, prefix, scopes, created_at) VALUES ('t1', 'u1', 't', ?, 'kp', 'read,write', 0)").bind(await sha256(tok)).run();
  });

  it('liefert Notiz, Gericht des Abends und Listenstand', async () => {
    const ada = { id: 'u1', email: 'a@example.org', name: 'Ada', role: 'admin', lang: 'de', theme: 'system', email_verified: 1, notify_push: 0, notify_digest: 0, default_list_id: null, created_at: 0 } as any;
    const list = await createList(env, ada, { name: 'Wocheneinkauf' });
    await env.DB.prepare("UPDATE users SET default_list_id = ? WHERE id = 'u1'").bind(list).run();
    for (const [i, n] of ['Milch', 'Brot', 'Eier'].entries()) await env.DB.prepare("INSERT INTO list_items (id, list_id, name, status, created_at, updated_at) VALUES (?, ?, ?, 'open', 0, 0)").bind('i' + i, list, n).run();
    await env.DB.prepare("INSERT INTO list_members (list_id, user_id, role, joined_at) VALUES (?, 'u2', 'editor', 0)").bind(list).run();
    await env.DB.prepare("INSERT INTO activity (id, list_id, user_id, type, created_at) VALUES ('a1', ?, 'u2', 'notify_going', ?)").bind(list, Date.now() - 60_000).run();
    await env.DB.prepare("INSERT INTO meal_plan (id, user_id, day, slot, title, servings, created_at) VALUES ('m1', 'u1', '2026-12-01', 'dinner', 'Spaghetti pomodoro', 4, 0), ('m2', 'u1', '2026-12-03', 'dinner', 'Linsen-Bolognese', 4, 0)").run();
    const r = await call('/api/today?day=2026-12-01');
    expect(r.status).toBe(200);
    expect(r.body.tonight).toMatchObject({ title: 'Spaghetti pomodoro', servings: 4 });
    expect(r.body.list).toMatchObject({ name: 'Wocheneinkauf', open: 3 });
    const text = r.body.note.map((s: any[]) => s.map((p) => p.text).join('')).join(' ');
    expect(text).toBe('Lea ist gerade im Laden. Auf der Liste „Wocheneinkauf“ stehen 3 Artikel. Donnerstag gibt es Linsen-Bolognese.');
  });

  it('ohne Daten: Hinweis zum Planen', async () => {
    const r = await call('/api/today?day=2026-12-01');
    expect(r.status).toBe(200);
    expect(r.body.tonight).toBeNull();
    expect(r.body.note[0].at(-1).link).toEqual({ kind: 'plan' });
  });
});
