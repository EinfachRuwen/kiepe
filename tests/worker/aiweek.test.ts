import { describe, it, expect, beforeEach } from 'vitest';
import { Hono } from 'hono';
import { createEnv, hasSqlite } from '../support/d1';
import { migrate } from '../../worker/schema';
import { sha256, HttpError } from '../../worker/util';
import { authenticate } from '../../worker/auth';
import { aiWeekRoutes, validateWeek } from '../../worker/routes/aiweek';
import { recordUsage, FREE_NEURONS } from '../../worker/aiusage';
import worker from '../../worker/index';

const ctx = { waitUntil: () => undefined, passThroughOnException: () => undefined } as any;
const app = new Hono<any>();
app.onError((err, c) => (err instanceof HttpError ? c.json({ error: err.code, message: err.message }, err.status as 400) : c.json({ error: 'internal' }, 500)));
app.use('/api/*', authenticate);
app.route('/api', aiWeekRoutes);

describe('Woche mit KI: Prüfung der Antwort', () => {
  const by = new Map([[1, { id: 'a', title: 'A' }], [2, { id: 'b', title: 'B' }]]);
  const free = ['2026-12-07', '2026-12-08'];
  it('verwirft erfundene Rezepte, fremde Tage und Doppelte', () => {
    const out = validateWeek({ days: [
      { day: '2026-12-07', n: 1, why: 'schnell' }, { day: '2026-12-08', n: 1 }, { day: '2026-12-08', n: 99 }, { day: '2026-12-09', n: 2 }, { day: '2026-12-08', n: 2, why: 'x' },
    ] }, free, by);
    expect(out).toEqual([{ day: '2026-12-07', recipeId: 'a', title: 'A', why: 'schnell' }, { day: '2026-12-08', recipeId: 'b', title: 'B', why: 'x' }]);
  });
  it('kommt mit Müll klar', () => {
    expect(validateWeek(null, free, by)).toEqual([]);
    expect(validateWeek({ days: 'x' }, free, by)).toEqual([]);
  });
});

describe.skipIf(!hasSqlite)('Woche mit KI: API', () => {
  let env: any;
  let prompts: any[] = [];
  const tokens = { u1: 'kp_ada_token_123456789', u2: 'kp_bob_token_123456789' };
  const headers = (who: 'u1' | 'u2', json = true) => { const h = new Headers({ authorization: `Bearer ${tokens[who]}` }); if (json) h.set('content-type', 'application/json'); return h; };
  const week = async (who: 'u1' | 'u2', body: unknown) => { const r = await app.fetch(new Request('https://kiepe.example/api/mealplan/ai-week', { method: 'POST', headers: headers(who), body: JSON.stringify(body) }), env, ctx); return { status: r.status, body: (await r.json()) as any }; };
  const api = async (who: 'u1' | 'u2', path: string, json?: unknown) => { const r = await worker.fetch(new Request(`https://kiepe.example${path}`, { method: json ? 'POST' : 'GET', headers: headers(who), body: json ? JSON.stringify(json) : undefined }), env, ctx); return { status: r.status, body: (await r.json()) as any }; };
  const ids: Record<string, string> = {};
  beforeEach(async () => {
    ({ env } = createEnv());
    prompts = [];
    await migrate(env.DB);
    await env.DB.prepare("INSERT INTO users (id, email, name, password_hash, role, created_at) VALUES ('u1', 'a@example.org', 'Ada', 'x', 'admin', 0), ('u2', 'b@example.org', 'Bob', 'x', 'user', 0)").run();
    for (const [uid, tok] of Object.entries(tokens)) await env.DB.prepare("INSERT INTO api_tokens (id, user_id, name, token_hash, prefix, scopes, created_at) VALUES (?, ?, 't', ?, 'kp', 'read,write', 0)").bind(`t${uid}`, uid, await sha256(tok)).run();
    for (const t of ['Linsensuppe', 'Kürbisrisotto', 'Spaghetti Bolognese']) {
      const r = await api('u1', '/api/recipes', { title: t, ingredients: ['200 g Hauptzutat', '1 Zwiebel'], steps: ['Kochen'], totalMin: 30 });
      ids[t] = r.body.recipe?.id ?? r.body.id;
    }
    const x = await api('u2', '/api/recipes', { title: 'Geheimrezept von Bob', ingredients: ['1 Ei'], steps: ['Braten'] });
    ids.bob = x.body.recipe?.id ?? x.body.id;
    // Antwort der KI: Nummern aus der Liste (1 und 2), ein erfundenes Rezept und ein Tag außerhalb
    env.AI = { run: async (_m: string, input: any) => { prompts.push(input); return { response: JSON.stringify({ days: [{ day: '2099-01-05', n: 1, why: 'schnell' }, { day: '2099-01-06', n: 2, why: 'Abwechslung' }, { day: '2099-01-07', n: 77 }, { day: '2098-01-07', n: 1 }] }), usage: { prompt_tokens: 300, completion_tokens: 60 } }; } };
  });

  it('schlägt nur eigene, existierende Rezepte vor und speichert nichts', async () => {
    const r = await week('u1', { from: '2099-01-05', wishes: '2× vegetarisch' });
    expect(r.status).toBe(200);
    expect(r.body.days).toHaveLength(2);
    for (const d of r.body.days) expect(Object.values(ids)).toContain(d.recipeId);
    expect(r.body.days.map((d: any) => d.recipeId)).not.toContain(ids.bob);
    expect(r.body.days[0]).toMatchObject({ day: '2099-01-05', why: 'schnell' });
    expect((await env.DB.prepare('SELECT COUNT(*) AS n FROM meal_plan').first()).n).toBe(0);
    // Prompt: Wünsche und Titel ja, fremde Rezepte und Namen nein
    const text = JSON.stringify(prompts[0].messages);
    expect(text).toContain('2× vegetarisch');
    expect(text).toContain('Linsensuppe');
    expect(text).not.toContain('Geheimrezept');
    expect(text).not.toContain('Ada');
    expect(text).not.toContain('a@example.org');
    expect(ids.Linsensuppe && text).not.toContain(ids.Linsensuppe);
  });

  it('zählt den Verbrauch als „prompt“', async () => {
    await week('u1', { from: '2099-01-05' });
    const row = await env.DB.prepare("SELECT calls, neurons FROM ai_usage WHERE user_id = 'u1' AND kind = 'prompt'").first();
    expect(row.calls).toBe(1);
    expect(row.neurons).toBeGreaterThan(0);
  });

  it('lässt belegte Abende aus', async () => {
    await api('u1', '/api/mealplan', { day: '2099-01-05', slot: 'dinner', title: 'Bei Oma' });
    const r = await week('u1', { from: '2099-01-05' });
    expect(r.body.days.map((d: any) => d.day)).toEqual(['2099-01-06']);
  });

  it('ohne Workers AI 501, im Sparmodus 503', async () => {
    delete env.AI;
    expect((await week('u1', { from: '2099-01-05' })).status).toBe(501);
    env.AI = { run: async () => ({ response: '{}' }) };
    await recordUsage(env, 'u1', 'scan', FREE_NEURONS);
    const r = await week('u1', { from: '2099-01-05' });
    expect(r.status).toBe(503);
    expect(r.body.error).toBe('ai_budget');
  });

  it('meldet Fehler der KI verständlich', async () => {
    env.AI = { run: async () => { throw new Error('boom'); } };
    expect((await week('u1', { from: '2099-01-05' })).status).toBe(502);
    env.AI = { run: async () => { throw new Error('3036: daily allocation exceeded'); } };
    expect((await week('u1', { from: '2099-01-05' })).status).toBe(503);
  });

  it('prüft die Eingabe', async () => {
    expect((await week('u1', { from: 'morgen' })).status).toBe(400);
  });
});
