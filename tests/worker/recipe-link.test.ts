// Kiepe-Link: Rezept innerhalb der Instanz weitergeben – öffnen, wenn schon da, sonst ins Standard-Kochbuch übernehmen.
import { describe, it, expect, beforeEach } from 'vitest';
import { createEnv, hasSqlite } from '../support/d1';
import { migrate } from '../../worker/schema';
import { sha256 } from '../../worker/util';
import { createRecipe, ensureCookbooks } from '../../worker/recipebook';
import worker from '../../worker/index';

const ctx = { waitUntil: () => undefined, passThroughOnException: () => undefined } as any;

describe.skipIf(!hasSqlite)('Kiepe-Link für Rezepte', () => {
  let env: any;
  let recipeId: string;
  const call = async (path: string, as: string, json?: unknown) => worker.fetch(new Request(`https://kiepe.example${path}`, {
    method: json === undefined ? 'GET' : 'POST', body: json === undefined ? undefined : JSON.stringify(json),
    headers: { cookie: `kiepe_session=sess-${as}`, 'x-csrf-token': `c-${as}`, 'content-type': 'application/json' },
  }), env, ctx);
  const linkOf = async (as: string) => new URL(((await (await call(`/api/recipes/${recipeId}/link`, as)).json()) as { url: string }).url);

  beforeEach(async () => {
    ({ env } = createEnv());
    await migrate(env.DB);
    for (const [id, name, lang] of [['ada', 'Ada', 'de'], ['bo', 'Bo', 'de'], ['cy', 'Cy', 'en']]) {
      await env.DB.prepare('INSERT INTO users (id, email, name, password_hash, role, email_verified, lang, created_at) VALUES (?, ?, ?, ?, ?, 1, ?, 0)').bind(id, `${id}@example.org`, name, 'x', 'user', lang).run();
      await env.DB.prepare('INSERT INTO sessions (id, user_id, csrf, created_at, expires_at) VALUES (?, ?, ?, 0, ?)').bind(await sha256(`sess-${id}`), id, `c-${id}`, Date.now() + 1e7).run();
    }
    const book = await ensureCookbooks(env, 'ada');
    recipeId = await createRecipe(env, 'ada', book, { title: 'Linsensuppe', ingredients: ['200 g rote Linsen'], steps: ['Kochen.'], sourceUrl: 'https://example.org/linsen' });
  });

  it('Link zeigt auf die Rezeptseite mit Schlüssel', async () => {
    const u = await linkOf('ada');
    expect(u.pathname).toBe(`/recipes/${recipeId}`);
    expect(u.searchParams.get('k')).toMatch(/^[\w-]{20,}$/);
    expect((await linkOf('ada')).href).toBe(u.href);
  });

  it('wer das Rezept schon sehen darf, landet direkt darin', async () => {
    const k = (await linkOf('ada')).searchParams.get('k');
    expect(await (await call(`/api/recipes/${recipeId}/open-link`, 'ada', { k })).json()).toEqual({ id: recipeId, imported: false });
  });

  it('andere bekommen eine Kopie im Standard-Kochbuch, beim zweiten Mal dieselbe', async () => {
    const k = (await linkOf('ada')).searchParams.get('k');
    const r = await call(`/api/recipes/${recipeId}/open-link`, 'bo', { k });
    expect(r.status).toBe(201);
    const first = await r.json() as any;
    expect(first).toMatchObject({ imported: true, cookbook: 'Meine Rezepte' });
    expect(first.id).not.toBe(recipeId);
    const copy = await (await call(`/api/recipes/${first.id}`, 'bo')).json() as any;
    expect(copy.recipe).toMatchObject({ title: 'Linsensuppe', sourceUrl: 'https://example.org/linsen' });
    const again = await (await call(`/api/recipes/${recipeId}/open-link`, 'bo', { k })).json() as any;
    expect(again).toEqual({ id: first.id, imported: false, existing: true });
  });

  it('falscher Schlüssel: nichts wird übernommen', async () => {
    const r = await call(`/api/recipes/${recipeId}/open-link`, 'cy', { k: 'falsch' });
    expect(r.status).toBe(404);
    expect(await r.json()).toMatchObject({ message: 'This link is invalid.' });
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM recipes WHERE title = 'Linsensuppe'").first()).toMatchObject({ n: 1 });
  });

  it('ohne Zugriff gibt es keinen Link', async () => {
    expect((await call(`/api/recipes/${recipeId}/link`, 'bo')).status).toBe(404);
  });
});
