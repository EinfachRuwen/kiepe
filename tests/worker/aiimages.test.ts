import { describe, it, expect, beforeEach } from 'vitest';
import { createEnv, hasSqlite } from '../support/d1';
import { migrate } from '../../worker/schema';
import { sha256 } from '../../worker/util';
import { computeQuota, imageSettings, recordUsage, utcDay, AUTO_MAX_PER_USER, NEURONS_PER_IMAGE, NEURONS_PER_PROMPT, FREE_NEURONS, type QuotaInput } from '../../worker/aiusage';
import { removeBackground } from '../../shared/imagebg';
import worker from '../../worker/index';

const ctx = { waitUntil: () => undefined, passThroughOnException: () => undefined } as any;
const base = (over: Partial<QuotaInput> = {}): QuotaInput => ({
  settings: imageSettings({}), isAdmin: false, neuronsToday: 0, imageNeuronsToday: 0, mineToday: 0, others: [], ...over,
});
const COST = NEURONS_PER_IMAGE + NEURONS_PER_PROMPT;

describe('KI-Bilder: Limits passen sich an', () => {
  it('gibt allein viel, aber nie mehr als die Obergrenze', () => {
    const q = computeQuota(base());
    expect(q.limit).toBe(Math.min(AUTO_MAX_PER_USER, Math.floor((FREE_NEURONS * 0.5) / COST)));
    expect(q.remaining).toBe(q.limit);
  });
  it('wird kleiner, je mehr andere Bilder erstellen', () => {
    const alone = computeQuota(base()).limit!;
    const few = computeQuota(base({ others: [{ today: 0, avg: 5 }] })).limit!;
    const many = computeQuota(base({ others: Array.from({ length: 12 }, () => ({ today: 2, avg: 10 })) })).limit!;
    expect(few).toBeLessThanOrEqual(alone);
    expect(many).toBeLessThan(few);
    expect(many).toBeGreaterThanOrEqual(3);
  });
  it('hält Abstand zum Freikontingent, auch wenn Rezept-Scans viel verbraucht haben', () => {
    const q = computeQuota(base({ neuronsToday: FREE_NEURONS * 0.8 - COST / 2 }));
    expect(q.remaining).toBe(0);
    expect(q.reason).toBe('instance');
    expect(computeQuota(base({ neuronsToday: FREE_NEURONS * 0.8 - COST / 2, settings: { ...imageSettings({}), beyondFree: true } })).remaining).toBeGreaterThan(0);
  });
  it('meldet ein erreichtes persönliches Limit', () => {
    const q = computeQuota(base({ settings: imageSettings({ ai_image_limit: 'fixed', ai_image_per_user: '4' }), mineToday: 4 }));
    expect(q).toMatchObject({ limit: 4, remaining: 0, reason: 'personal' });
  });
  it('Admins und „ohne Limit“ sind frei, ausgeschaltet ist aus', () => {
    expect(computeQuota(base({ isAdmin: true, mineToday: 999 })).unlimited).toBe(true);
    expect(computeQuota(base({ isAdmin: true, settings: imageSettings({ ai_image_admin_exempt: 'false' }), mineToday: 999 })).remaining).toBe(0);
    expect(computeQuota(base({ settings: imageSettings({ ai_image_limit: 'none' }), mineToday: 999 })).unlimited).toBe(true);
    expect(computeQuota(base({ settings: imageSettings({ ai_images: 'false' }) }))).toMatchObject({ enabled: false, reason: 'off' });
  });
});

describe('KI-Icons: weißer Hintergrund wird freigestellt', () => {
  it('macht nur den mit dem Rand verbundenen weißen Bereich durchsichtig', () => {
    // 5×5: weißer Rand, roter Ring, weißes Loch in der Mitte (gehört zum Motiv)
    const w = 5; const d = new Uint8ClampedArray(w * w * 4).fill(255);
    const red = [[1, 1], [2, 1], [3, 1], [1, 2], [3, 2], [1, 3], [2, 3], [3, 3]];
    for (const [x, y] of red) { const i = (y * w + x) * 4; d[i] = 200; d[i + 1] = 40; d[i + 2] = 30; }
    removeBackground(d, w, w);
    expect(d[3]).toBe(0); // Ecke
    expect(d[(1 * w + 1) * 4 + 3]).toBe(255); // Ring bleibt
    expect(d[(2 * w + 2) * 4 + 3]).toBe(255); // Loch im Motiv bleibt
  });
});

describe.skipIf(!hasSqlite)('KI-Bilder: API', () => {
  let env: any;
  const tokens = { u1: 'kp_ada_token_123456789', u2: 'kp_bob_token_123456789' };
  const JPEG_B64 = '/9j/4AAQSkZJRgABAQAAAQABAAD';
  let runs: Array<{ model: string; input: any }> = [];
  const call = async (who: 'u1' | 'u2', path: string, json?: unknown) => {
    const headers = new Headers({ authorization: `Bearer ${tokens[who]}` });
    let body: string | undefined;
    if (json !== undefined) { headers.set('content-type', 'application/json'); body = JSON.stringify(json); }
    const r = await worker.fetch(new Request(`https://kiepe.example${path}`, { method: json === undefined ? 'GET' : 'POST', headers, body }), env, ctx);
    return { status: r.status, body: (await r.json()) as any };
  };
  beforeEach(async () => {
    ({ env } = createEnv());
    runs = [];
    env.AI = { run: async (model: string, input: any) => { runs.push({ model, input }); return model.includes('flux') ? { image: JPEG_B64 } : { response: '{"en":"a ripe yellow banana"}', usage: { prompt_tokens: 100, completion_tokens: 20 } }; } };
    await migrate(env.DB);
    await env.DB.prepare("INSERT INTO users (id, email, name, password_hash, role, created_at) VALUES ('u1', 'a@example.org', 'Ada', 'x', 'admin', 0), ('u2', 'b@example.org', 'Bob', 'x', 'user', 0)").run();
    for (const [uid, tok] of Object.entries(tokens)) await env.DB.prepare("INSERT INTO api_tokens (id, user_id, name, token_hash, prefix, scopes, created_at) VALUES (?, ?, 't', ?, 'kp', 'read,write', 0)").bind(`t${uid}`, uid, await sha256(tok)).run();
  });

  it('erstellt ein Bild, übersetzt die Beschreibung und zählt den Verbrauch', async () => {
    const r = await call('u2', '/api/ai/image', { kind: 'icon', subject: 'Banane' });
    expect(r.status).toBe(200);
    expect(r.body.image).toBe(`data:image/jpeg;base64,${JPEG_B64}`);
    expect(runs.find((x) => x.model.includes('flux'))!.input.prompt).toContain('a ripe yellow banana');
    expect(r.body.quota).toMatchObject({ used: 1, unlimited: false });
    const row = await env.DB.prepare("SELECT calls, neurons FROM ai_usage WHERE user_id = 'u2' AND kind = 'image' AND day = ?").bind(utcDay()).first();
    expect(row).toMatchObject({ calls: 1, neurons: NEURONS_PER_IMAGE });
  });

  it('stoppt bei erreichtem Limit und zählt fehlgeschlagene Bilder nicht', async () => {
    await env.DB.prepare("INSERT INTO settings (key, value) VALUES ('ai_image_limit', 'fixed'), ('ai_image_per_user', '1')").run();
    env.AI.run = async (model: string) => { if (model.includes('flux')) throw new Error('boom'); return { response: '{"en":"x"}' }; };
    expect((await call('u2', '/api/ai/image', { kind: 'recipe', subject: 'Linsensuppe' })).status).toBe(502);
    expect((await call('u2', '/api/ai/images')).body).toMatchObject({ used: 0, remaining: 1 });
    env.AI.run = async (model: string) => (model.includes('flux') ? { image: JPEG_B64 } : { response: '{}' });
    expect((await call('u2', '/api/ai/image', { kind: 'recipe', subject: 'Linsensuppe' })).status).toBe(200);
    const blocked = await call('u2', '/api/ai/image', { kind: 'recipe', subject: 'Linsensuppe' });
    expect(blocked.status).toBe(429);
    expect(blocked.body.error).toBe('ai_image_limit');
    // Admin ist ausgenommen
    expect((await call('u1', '/api/ai/images')).body.unlimited).toBe(true);
  });

  it('ist aus, wenn der Admin KI-Bilder abschaltet', async () => {
    await env.DB.prepare("INSERT INTO settings (key, value) VALUES ('ai_images', 'false')").run();
    expect((await call('u2', '/api/ai/image', { kind: 'icon', subject: 'Milch' })).status).toBe(403);
    expect((await call('u2', '/api/ai')).body.images).toMatchObject({ enabled: false });
  });

  it('zählt auch Rezept-Scans ins Tagesbudget', async () => {
    await recordUsage(env, 'u1', 'scan', FREE_NEURONS * 0.8);
    const q = (await call('u2', '/api/ai/images')).body;
    expect(q).toMatchObject({ remaining: 0, reason: 'instance' });
  });
});
