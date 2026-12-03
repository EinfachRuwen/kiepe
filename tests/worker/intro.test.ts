import { describe, it, expect, beforeEach } from 'vitest';
import { createEnv, hasSqlite } from '../support/d1';
import { migrate } from '../../worker/schema';
import { sha256 } from '../../worker/util';
import worker from '../../worker/index';

const ctx = { waitUntil: () => undefined, passThroughOnException: () => undefined } as any;

async function session(env: any, userId: string, token: string, csrf: string) {
  await env.DB.prepare('INSERT INTO sessions (id, user_id, csrf, user_agent, created_at, expires_at) VALUES (?, ?, ?, \'\', 0, ?)').bind(await sha256(token), userId, csrf, Date.now() + 864e5).run();
  return { cookie: `kiepe_session=${token}`, 'x-csrf-token': csrf, 'content-type': 'application/json' };
}

describe.skipIf(!hasSqlite)('Einstieg erneut zeigen', () => {
  let env: any;
  beforeEach(async () => {
    env = createEnv().env;
    await migrate(env.DB);
    await env.DB.prepare("INSERT INTO users (id, email, name, password_hash, role, created_at) VALUES ('a1', 'admin@example.org', 'Ada', 'x', 'admin', 0), ('u2', 'bo@example.org', 'Bo', 'x', 'user', 0)").run();
  });

  it('Admin setzt den Merker, der Nutzer sieht ihn in /api/me und setzt ihn nach dem Einstieg zurück', async () => {
    const admin = await session(env, 'a1', 'admin-token-1234567890', 'csrfA');
    const user = await session(env, 'u2', 'user-token-12345678901', 'csrfU');
    const call = (path: string, headers: any, init: RequestInit = {}) => worker.fetch(new Request(`https://kiepe.example${path}`, { ...init, headers }), env, ctx);

    expect(((await (await call('/api/me', user)).json()) as any).user.show_intro).toBe(0);
    expect((await call('/api/admin/users/u2', admin, { method: 'PATCH', body: JSON.stringify({ showIntro: true }) })).status).toBe(200);
    const users = ((await (await call('/api/admin/users', admin)).json()) as any).users;
    expect(users.find((u: any) => u.id === 'u2').show_intro).toBe(1);
    expect(((await (await call('/api/me', user)).json()) as any).user.show_intro).toBe(1);

    expect((await call('/api/me', user, { method: 'PATCH', body: JSON.stringify({ introSeen: true }) })).status).toBe(200);
    expect(((await (await call('/api/me', user)).json()) as any).user.show_intro).toBe(0);
  });

  it('nur Admins dürfen den Merker setzen', async () => {
    const user = await session(env, 'u2', 'user-token-12345678901', 'csrfU');
    const r = await worker.fetch(new Request('https://kiepe.example/api/admin/users/a1', { method: 'PATCH', headers: user, body: JSON.stringify({ showIntro: true }) }), env, ctx);
    expect(r.status).toBe(403);
  });
});
