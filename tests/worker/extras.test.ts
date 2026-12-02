import { describe, it, expect, beforeEach } from 'vitest';
import { createEnv, hasSqlite } from '../support/d1';
import { migrate } from '../../worker/schema';
import { createList } from '../../worker/lists';
import { sha256 } from '../../worker/util';
import { parseFeed } from '../../worker/routes/extras';
import { extractJson } from '../../worker/ai';
import { makeAheadStep } from '../../shared/recipe/steps';
import worker from '../../worker/index';

const ctx = { waitUntil: () => undefined, passThroughOnException: () => undefined } as any;
const ada = { id: 'u1', email: 'a@example.org', name: 'Ada', role: 'admin', lang: 'de', theme: 'system', email_verified: 1, notify_push: 0, notify_digest: 0, default_list_id: null, created_at: 0 } as const;
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 1, 2, 3]);

describe('Hilfen', () => {
  it('liest RSS und Atom', () => {
    const rss = '<rss><channel><title>Blog</title><item><title><![CDATA[Linsen & Reis]]></title><link>https://b.example/linsen</link><pubDate>Tue, 01 Dec 2026 10:00:00 GMT</pubDate><description>&lt;img src="https://s.w.org/images/core/emoji/x.svg"&gt;</description><media:content url="https://b.example/l.jpg"/></item></channel></rss>';
    expect(parseFeed(rss).items[0]).toMatchObject({ title: 'Linsen & Reis', link: 'https://b.example/linsen', image: 'https://b.example/l.jpg', feed: 'Blog' });
    const atom = '<feed><title>A</title><entry><title>Tee</title><link href="https://a.example/tee"/><updated>2026-12-01T00:00:00Z</updated></entry></feed>';
    expect(parseFeed(atom).items[0].link).toBe('https://a.example/tee');
  });
  it('erkennt Vorlauf und liest JSON aus Modellantworten', () => {
    expect(makeAheadStep(['Bohnen über Nacht einweichen.', 'Kochen.'])).toBe('Bohnen über Nacht einweichen.');
    expect(makeAheadStep(['Teig 12 Stunden gehen lassen.'])).toBe('Teig 12 Stunden gehen lassen.');
    expect(makeAheadStep(['10 Minuten kochen.'])).toBeNull();
    expect(extractJson({ response: 'Hier: ```json\n{"title":"X"}\n```' })).toEqual({ title: 'X' });
  });
});

describe.skipIf(!hasSqlite)('Rezept-Extras und Haushalt: API', () => {
  let env: any;
  const tokens = { u1: 'kp_ada_token_123456789', u2: 'kp_bob_token_123456789' };
  const call = async (who: 'u1' | 'u2' | null, path: string, init: RequestInit & { json?: unknown } = {}) => {
    const headers = new Headers(init.headers);
    if (who) headers.set('authorization', `Bearer ${tokens[who]}`);
    let body = init.body;
    if (init.json !== undefined) { headers.set('content-type', 'application/json'); body = JSON.stringify(init.json); }
    const r = await worker.fetch(new Request(`https://kiepe.example${path}`, { ...init, headers, body }), env, ctx);
    return { status: r.status, body: (r.headers.get('content-type')?.includes('json') ? await r.json() : await r.text()) as any };
  };
  beforeEach(async () => {
    ({ env } = createEnv());
    await migrate(env.DB);
    await env.DB.prepare("INSERT INTO users (id, email, name, password_hash, role, created_at) VALUES ('u1', 'a@example.org', 'Ada', 'x', 'admin', 0), ('u2', 'b@example.org', 'Bob', 'x', 'user', 0)").run();
    for (const [uid, tok] of Object.entries(tokens)) await env.DB.prepare("INSERT INTO api_tokens (id, user_id, name, token_hash, prefix, scopes, created_at) VALUES (?, ?, 't', ?, 'kp', 'read,write', 0)").bind(`t${uid}`, uid, await sha256(tok)).run();
  });

  it('teilt im Haushalt alle Listen und Kochbücher, auch neue', async () => {
    const list1 = await createList(env, { ...ada }, { name: 'Einkauf' });
    await call('u1', '/api/recipes'); // legt „Meine Rezepte“ an
    await call('u1', '/api/household', { method: 'POST', json: { name: 'Zuhause' } });
    const inv = await call('u1', '/api/household/invite', { method: 'POST', json: {} });
    const tok = inv.body.url.split('/haushalt/')[1];
    expect((await call('u2', `/api/household-invites/${tok}`)).body).toMatchObject({ name: 'Zuhause', inviter: 'Ada' });
    await call('u2', `/api/household-invites/${tok}/accept`, { method: 'POST', json: {} });
    const lists = await env.DB.prepare("SELECT list_id FROM list_members WHERE user_id = 'u2'").all();
    expect(lists.results.map((r: any) => r.list_id)).toContain(list1);
    const lib = await call('u2', '/api/recipes');
    expect(lib.body.cookbooks.map((b: any) => b.name)).toContain('Meine Rezepte');
    const list2 = await createList(env, { ...ada, default_list_id: list1 }, { name: 'Drogerie' });
    expect((await env.DB.prepare("SELECT 1 FROM list_members WHERE user_id = 'u2' AND list_id = ?").bind(list2).first())).toBeTruthy();
    await call('u2', '/api/household/members/u2', { method: 'DELETE' });
    expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM list_members WHERE user_id = 'u2'").first()).n).toBe(0);
  });

  it('Fotos, Kommentare und Kalender-Abo', async () => {
    const rec = await call('u1', '/api/recipes', { method: 'POST', json: { title: 'Chili', steps: ['Bohnen über Nacht einweichen.', 'Kochen.'] } });
    const id = rec.body.recipe.id;
    const ph = await call('u1', `/api/recipes/${id}/photos?step=2`, { method: 'POST', body: JPEG });
    expect(ph.status).toBe(201);
    await call('u1', `/api/recipes/${id}/comments`, { method: 'POST', json: { text: 'Mit mehr Kreuzkümmel!' } });
    const d = await call('u1', `/api/recipes/${id}`);
    expect(d.body.photos).toEqual([{ id: ph.body.id, step: 2, url: ph.body.url }]);
    expect(d.body.comments[0]).toMatchObject({ text: 'Mit mehr Kreuzkümmel!', by: 'Ada' });
    const day = new Date(Date.now() + 864e5).toISOString().slice(0, 10);
    await call('u1', '/api/mealplan', { method: 'POST', json: { day, recipeId: id, servings: 4 } });
    const plan = await call('u1', `/api/mealplan?from=${day}&to=${day}`);
    expect(plan.body.entries[0].makeAhead).toBe('Bohnen über Nacht einweichen.');
    const cal = await call('u1', '/api/mealplan/calendar', { method: 'POST', json: {} });
    const ics = await call(null, cal.body.url.replace('https://kiepe.example', ''));
    expect(ics.body).toContain('BEGIN:VCALENDAR');
    expect(ics.body).toContain('SUMMARY:Abend: Chili');
    expect(ics.body).toContain('Vorbereiten: Bohnen über Nacht einweichen.');
    expect((await call(null, '/api/mealplan/calendar.ics?t=falsch12345678901234567890')).status).toBe(404);
  });

  it('KI: ohne Binding ein klarer Hinweis, mit Binding ein Rezept aus dem Foto', async () => {
    expect((await call('u1', '/api/ai')).body).toEqual({ enabled: false, images: null });
    expect((await call('u1', '/api/recipes/scan', { method: 'POST', json: { images: ['data:image/jpeg;base64,AAAA'] } })).status).toBe(501);
    let seen: any = null;
    env.AI = { run: async (_m: string, input: any) => { seen = input; return { response: '{"title":"Omas Gulasch","servings":4,"ingredients":["1 kg Rindfleisch","3 Zwiebeln"],"steps":["Anbraten.","2 Stunden schmoren."]}' }; } };
    const r = await call('u1', '/api/recipes/scan', { method: 'POST', json: { images: ['data:image/jpeg;base64,AAAA'] } });
    expect(r.body.recipe).toMatchObject({ title: 'Omas Gulasch', servings: 4, ingredients: ['1 kg Rindfleisch', '3 Zwiebeln'] });
    expect(seen.messages[1].content[1]).toEqual({ type: 'image_url', image_url: { url: 'data:image/jpeg;base64,AAAA' } });
    const rec = await call('u1', '/api/recipes', { method: 'POST', json: { title: 'Gulasch', servings: 4, ingredients: ['1 kg Rindfleisch'] } });
    env.AI = { run: async () => ({ response: { calories: '520 kcal', protein: '45 g' } }) };
    const n = await call('u1', `/api/recipes/${rec.body.recipe.id}/nutrition`, { method: 'POST', json: {} });
    expect(n.body.nutrition).toMatchObject({ calories: '520 kcal', protein: '45 g' });
  });
});
