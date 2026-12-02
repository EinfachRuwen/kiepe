import { describe, it, expect, beforeEach } from 'vitest';
import { createEnv, hasSqlite } from '../support/d1';
import { migrate } from '../../worker/schema';
import { createList, listDetail } from '../../worker/lists';
import { sha256 } from '../../worker/util';
import { transferCookbooks } from '../../worker/recipebook';
import worker from '../../worker/index';

const ctx = { waitUntil: () => undefined, passThroughOnException: () => undefined } as any;
const ada = { id: 'u1', email: 'a@example.org', name: 'Ada Lovelace', role: 'admin', lang: 'de', theme: 'system', email_verified: 1, notify_push: 0, notify_digest: 0, default_list_id: null, created_at: 0 } as const;
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 2, 3, 4, 5]);

describe.skipIf(!hasSqlite)('Rezepte: API', () => {
  let env: any;
  const tokens = { u1: 'kp_ada_token_123456789', u2: 'kp_bob_token_123456789' };
  const call = async (who: 'u1' | 'u2' | null, path: string, init: RequestInit & { json?: unknown } = {}) => {
    const headers = new Headers(init.headers);
    if (who) headers.set('authorization', `Bearer ${tokens[who]}`);
    let body = init.body;
    if (init.json !== undefined) { headers.set('content-type', 'application/json'); body = JSON.stringify(init.json); }
    const r = await worker.fetch(new Request(`https://kiepe.example${path}`, { ...init, headers, body }), env, ctx);
    const text = r.headers.get('content-type')?.includes('json') ? await r.json() : await r.text();
    return { status: r.status, body: text as any, headers: r.headers };
  };
  beforeEach(async () => {
    ({ env } = createEnv());
    env.ASSETS = { fetch: async () => new Response('<!doctype html><html><head><title>Kiepe</title></head><body><div id="app"></div></body></html>', { headers: { 'content-type': 'text/html' } }) };
    await migrate(env.DB);
    await env.DB.prepare("INSERT INTO users (id, email, name, password_hash, role, created_at) VALUES ('u1', 'a@example.org', 'Ada Lovelace', 'x', 'admin', 0), ('u2', 'b@example.org', 'Bob', 'x', 'user', 0)").run();
    for (const [uid, tok] of Object.entries(tokens)) await env.DB.prepare("INSERT INTO api_tokens (id, user_id, name, token_hash, prefix, scopes, created_at) VALUES (?, ?, 'test', ?, 'kp_test', 'read,write', 0)").bind(`t${uid}`, uid, await sha256(tok)).run();
  });

  it('übernimmt alte Rezepte ins persönliche Kochbuch', async () => {
    await env.DB.prepare("INSERT INTO recipes (id, owner_id, title, servings, ingredients, instructions, tags, created_at, updated_at) VALUES ('old', 'u1', 'Altes Rezept', 2, '[\"200 g Mehl\"]', 'Rühren.\nBacken.', '[]', 1, 1)").run();
    const r = await call('u1', '/api/recipes');
    expect(r.status).toBe(200);
    expect(r.body.cookbooks).toHaveLength(1);
    expect(r.body.cookbooks[0]).toMatchObject({ name: 'Meine Rezepte', role: 'owner', recipeCount: 1 });
    expect(r.body.recipes[0]).toMatchObject({ id: 'old', steps: ['Rühren.', 'Backen.'], servings: 2, cookbookId: r.body.cookbooks[0].id });
  });

  it('legt an, ändert, sortiert in Ordner und löscht', async () => {
    const c = await call('u1', '/api/recipes', { method: 'POST', json: { title: 'Linsencurry', servings: 4, ingredients: ['200 g rote Linsen', '400 ml Kokosmilch'], steps: ['Anbraten.', '20 Minuten köcheln.'], tags: ['Vegan'], prepMin: 10, nutrition: { calories: '420 kcal' } } });
    expect(c.status).toBe(201);
    const id = c.body.recipe.id;
    const f = await call('u1', '/api/recipe-folders', { method: 'POST', json: { name: 'Abendessen' } });
    const smart = await call('u1', '/api/recipe-folders', { method: 'POST', json: { name: 'Schnell', rule: { maxMinutes: 30 } } });
    expect(smart.status).toBe(201);
    expect((await call('u1', `/api/recipes/${id}`, { method: 'PATCH', json: { rating: 5, favorite: true, folderIds: [f.body.id] } })).status).toBe(200);
    const d = await call('u1', `/api/recipes/${id}`);
    expect(d.body.recipe).toMatchObject({ rating: 5, favorite: true, folderIds: [f.body.id], nutrition: { calories: '420 kcal' }, prepMin: 10 });
    expect(d.body.role).toBe('owner');
    const lib = await call('u1', '/api/recipes');
    expect(lib.body.folders.map((x: any) => [x.name, x.count, !!x.rule])).toEqual([['Abendessen', 1, false], ['Schnell', 0, true]]);
    expect((await call('u1', `/api/recipes/${id}`, { method: 'DELETE' })).status).toBe(200);
    expect((await call('u1', `/api/recipes/${id}`)).status).toBe(404);
  });

  it('importiert viele Rezepte und überspringt doppelte', async () => {
    const recipes = [{ title: 'A', sourceUid: 'crumb:1', ingredients: ['1 Ei'], steps: ['Kochen.'], folders: ['Frühstück'], tagColors: { Schnell: '#FC7C59' }, tags: ['Schnell'] }, { title: 'B', sourceUid: 'crumb:2' }];
    const r1 = await call('u1', '/api/recipes/bulk', { method: 'POST', json: { recipes } });
    expect(r1.body.results.map((x: any) => x.status)).toEqual(['created', 'created']);
    const r2 = await call('u1', '/api/recipes/bulk', { method: 'POST', json: { recipes } });
    expect(r2.body.results.map((x: any) => x.status)).toEqual(['skipped', 'skipped']);
    const lib = await call('u1', '/api/recipes');
    expect(lib.body.recipes).toHaveLength(2);
    expect(lib.body.folders[0]).toMatchObject({ name: 'Frühstück', count: 1 });
    expect(lib.body.tagColors).toEqual([{ cookbookId: r1.body.cookbookId, name: 'Schnell', color: '#FC7C59' }]);
  });

  it('teilt Kochbücher per Einladung mit Rollen', async () => {
    const book = await call('u1', '/api/cookbooks', { method: 'POST', json: { name: 'Familie' } });
    const rec = await call('u1', '/api/recipes', { method: 'POST', json: { title: 'Omas Gulasch', cookbookId: book.body.id } });
    const inv = await call('u1', `/api/cookbooks/${book.body.id}/invites`, { method: 'POST', json: { role: 'viewer' } });
    const token = inv.body.url.split('/kochbuch/')[1];
    expect((await call('u2', `/api/cookbook-invites/${token}`)).body).toMatchObject({ name: 'Familie', inviter: 'Ada Lovelace', role: 'viewer' });
    expect((await call('u2', `/api/cookbook-invites/${token}/accept`, { method: 'POST', json: {} })).status).toBe(200);
    const lib = await call('u2', '/api/recipes');
    expect(lib.body.recipes.map((r: any) => r.title)).toEqual(['Omas Gulasch']);
    expect((await call('u2', `/api/recipes/${rec.body.recipe.id}`, { method: 'PATCH', json: { title: 'Meins' } })).status).toBe(403);
    await call('u1', `/api/cookbooks/${book.body.id}/members/u2`, { method: 'PATCH', json: { role: 'editor' } });
    expect((await call('u2', `/api/recipes/${rec.body.recipe.id}`, { method: 'PATCH', json: { title: 'Gulasch' } })).status).toBe(200);
    // Kontolöschung: das gemeinsame Kochbuch geht an Bob, die Rezepte bleiben
    await transferCookbooks(env, 'u1');
    await env.DB.prepare("DELETE FROM users WHERE id = 'u1'").run();
    const after = await call('u2', '/api/recipes');
    expect(after.body.recipes.map((r: any) => r.title)).toContain('Gulasch');
    expect(after.body.cookbooks.find((b: any) => b.name === 'Familie').role).toBe('owner');
  });

  it('setzt skalierte Zutaten auf die Einkaufsliste', async () => {
    const listId = await createList(env, { ...ada }, { name: 'Einkauf' });
    const rec = await call('u1', '/api/recipes', { method: 'POST', json: { title: 'Pfannkuchen', servings: 2, ingredients: ['# Teig', '250 ml Milch', '2 Eier', 'Salz'] } });
    const r = await call('u1', `/api/recipes/${rec.body.recipe.id}/to-list`, { method: 'POST', json: { listId, servings: 4, only: [1, 2] } });
    expect(r.body.added).toBe(2);
    const d = await listDetail(env, 'u1', listId);
    expect(d.items.map((i) => [i.name, i.spec]).sort()).toEqual([['Eier', '4 · für Pfannkuchen'], ['Milch', '500 ml · für Pfannkuchen']]);
  });

  it('speichert Bilder, teilt öffentlich mit Vorschau und widerruft', async () => {
    const rec = await call('u1', '/api/recipes', { method: 'POST', json: { title: 'Brot & "Butter"', ingredients: ['500 g Mehl'], description: 'Knusprig.' } });
    const id = rec.body.recipe.id;
    const up = await call('u1', `/api/recipes/${id}/image`, { method: 'PUT', body: JEPG_BODY(), headers: { 'content-type': 'image/jpeg' } });
    expect(up.status).toBe(200);
    const img = await worker.fetch(new Request(`https://kiepe.example${up.body.image}`, { headers: { authorization: `Bearer ${tokens.u1}` } }), env, ctx);
    expect(img.headers.get('content-type')).toBe('image/jpeg');
    expect((await call('u2', `/api/recipes/${id}/image`)).status).toBe(404);
    const bad = await call('u1', `/api/recipes/${id}/image`, { method: 'PUT', body: '<svg onload=alert(1)>', headers: { 'content-type': 'image/jpeg' } });
    expect(bad.status).toBe(415);
    const share = await call('u1', `/api/recipes/${id}/share`, { method: 'POST', json: {} });
    const token = share.body.url.split('/r/')[1];
    const pub = await call(null, `/api/public/recipes/${token}`);
    expect(pub.body.recipe).toMatchObject({ title: 'Brot & "Butter"', sharedBy: 'Ada' });
    expect(pub.body.recipe.id).toBeUndefined();
    expect(pub.body.recipe.image).toBe(`/api/public/recipes/${token}/image?v=${up.body.image.split('v=')[1]}`);
    expect((await call(null, `/api/public/recipes/${token}/image`)).status).toBe(200);
    const page = await call(null, `/r/${token}`);
    expect(page.body).toContain('<title>Brot &amp; &quot;Butter&quot;</title>');
    expect(page.body).toContain('og:image" content="https://kiepe.example/api/public/recipes/');
    expect(page.body).toContain('content="1 Zutat – Knusprig."');
    expect(page.body).toContain('og:site_name');
    await call('u1', `/api/recipes/${id}/share`, { method: 'DELETE' });
    expect((await call(null, `/api/public/recipes/${token}`)).status).toBe(404);
  });

  it('führt den Kochverlauf und plant gemeinsam', async () => {
    const book = await call('u1', '/api/cookbooks', { method: 'POST', json: { name: 'WG' } });
    const rec = await call('u1', '/api/recipes', { method: 'POST', json: { title: 'Chili', cookbookId: book.body.id } });
    const id = rec.body.recipe.id;
    await call('u1', `/api/recipes/${id}/cooked`, { method: 'POST', json: { note: 'Etwas schärfer', rating: 4 } });
    const d = await call('u1', `/api/recipes/${id}`);
    expect(d.body.recipe).toMatchObject({ cookedCount: 1, rating: 4 });
    expect(d.body.cooks[0]).toMatchObject({ note: 'Etwas schärfer', by: 'Ada Lovelace' });
    const inv = await call('u1', `/api/cookbooks/${book.body.id}/invites`, { method: 'POST', json: {} });
    await call('u2', `/api/cookbook-invites/${inv.body.url.split('/kochbuch/')[1]}/accept`, { method: 'POST', json: {} });
    await call('u1', '/api/mealplan', { method: 'POST', json: { day: '2026-12-03', recipeId: id, servings: 3 } });
    await call('u1', '/api/mealplan', { method: 'POST', json: { day: '2026-12-03', title: 'Reste' } });
    const plan = await call('u2', '/api/mealplan?from=2026-12-01&to=2026-12-07');
    expect(plan.body.entries.map((e: any) => [e.title, e.by])).toEqual([['Chili', 'Ada Lovelace']]);
  });

  it('bietet Rezept-Werkzeuge per MCP', async () => {
    const mcp = (name: string, args: unknown) => call('u1', '/mcp', { method: 'POST', json: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } } });
    const c = await mcp('create_recipe', { title: 'Tomatensuppe', servings: 2, ingredients: ['500 g Tomaten', '1 Zwiebel'], steps: ['Alles 20 Minuten kochen.'], tags: ['Suppe'], folders: ['Winter'] });
    expect(c.body.result.isError).toBeFalsy();
    const id = c.body.result.structuredContent.id;
    const l = await mcp('list_recipes', { query: 'tomaten', folder: 'Winter' });
    expect(l.body.result.structuredContent.recipes.map((r: any) => r.id)).toEqual([id]);
    const g = await mcp('get_recipe', { recipe_id: id, servings: 4 });
    expect(g.body.result.structuredContent.ingredientsScaled).toEqual(['1 kg Tomaten', '2 Zwiebeln']);
    const e = await mcp('export_recipe', { recipe_id: id, format: 'markdown' });
    expect(e.body.result.structuredContent.content).toContain('# Tomatensuppe');
    const t = await mcp('import_recipe_text', { text: 'Tee\n\nZutaten\n1 Beutel Tee\n\nZubereitung\nAufgießen.' });
    expect(t.body.result.structuredContent).toMatchObject({ title: 'Tee', ingredients: ['1 Beutel Tee'] });
  });
});

function JEPG_BODY() { return JPEG; }

describe.skipIf(!hasSqlite)('Rezepte in mehreren Kochbüchern', () => {
  it('teilt ein Rezept live in ein zweites Kochbuch und nimmt es wieder heraus', async () => {
    const { env } = createEnv();
    await migrate(env.DB);
    await env.DB.prepare("INSERT INTO users (id, email, name, password_hash, role, created_at) VALUES ('u1', 'a@example.org', 'Ada', 'x', 'admin', 0), ('u2', 'b@example.org', 'Mama', 'x', 'user', 0)").run();
    const tk: Record<string, string> = { u1: 'kp_ada_token_123456789', u2: 'kp_mum_token_123456789' };
    for (const [uid, tok] of Object.entries(tk)) await env.DB.prepare("INSERT INTO api_tokens (id, user_id, name, token_hash, prefix, scopes, created_at) VALUES (?, ?, 't', ?, 'kp', 'read,write', 0)").bind(`t${uid}`, uid, await sha256(tok)).run();
    const call = async (who: string, path: string, method = 'GET', json?: unknown) => {
      const r = await worker.fetch(new Request(`https://kiepe.example${path}`, { method, headers: { authorization: `Bearer ${tk[who]}`, ...(json ? { 'content-type': 'application/json' } : {}) }, body: json ? JSON.stringify(json) : undefined }), env, ctx);
      return { status: r.status, body: await r.json() as any };
    };
    const rec = await call('u1', '/api/recipes', 'POST', { title: 'Gulasch' });
    const mama = await call('u1', '/api/cookbooks', 'POST', { name: 'Mit Mama' });
    const inv = await call('u1', `/api/cookbooks/${mama.body.id}/invites`, 'POST', {});
    await call('u2', `/api/cookbook-invites/${inv.body.url.split('/kochbuch/')[1]}/accept`, 'POST', {});
    expect((await call('u2', '/api/recipes')).body.recipes).toHaveLength(0);
    await call('u1', `/api/recipes/${rec.body.recipe.id}/shares`, 'PUT', { cookbookIds: [mama.body.id] });
    const lib = await call('u2', '/api/recipes');
    expect(lib.body.recipes.map((r: any) => [r.title, r.sharedIn])).toEqual([['Gulasch', [mama.body.id]]]);
    await call('u1', `/api/recipes/${rec.body.recipe.id}`, 'PATCH', { title: 'Omas Gulasch' });
    expect((await call('u2', `/api/recipes/${rec.body.recipe.id}`)).body.recipe.title).toBe('Omas Gulasch');
    expect((await call('u1', '/api/recipes')).body.recipes).toHaveLength(1);
    await call('u1', `/api/recipes/${rec.body.recipe.id}/shares`, 'PUT', { cookbookIds: [] });
    expect((await call('u2', `/api/recipes/${rec.body.recipe.id}`)).status).toBe(404);
  });
});
