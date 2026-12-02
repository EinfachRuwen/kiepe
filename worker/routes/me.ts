import { Hono } from 'hono';
import { repurchase } from '../insights';
import { createIcon, deleteIcon, listIcons } from '../icons';
import { previewReset, resetIcons, restoreIcons } from '../iconreset';
import { z } from 'zod';
import type { AppEnv } from '../env';
import { auth, destroySession, PASSWORD_MIN, requireScope } from '../auth';
import { audit, rateLimit, requireListRole } from '../db';
import { hashPassword, verifyPassword } from '../crypto';
import { HttpError, clientIp, now, randomId, sha256 } from '../util';
import { parseBody } from '../validate';
import { addItems, createList, logActivity, transferOwnedLists } from '../lists';
import { importRecipe } from '../recipes';
import { loadCatalog, catalogOverrides } from '../catalog';
import { parseEntry, scaleEntry } from '../../shared/parser';
import { normalize } from '../../shared/normalize';
import { getVapidKeys, pushToUsers } from '../push';
import { sendVerification } from './public';
import { storeOrder, type StoreRow } from '../storeorder';

export const meRoutes = new Hono<AppEnv>();

/** Nur http(s)-Adressen übernehmen (Import-Dateien sind nicht vertrauenswürdig). */
function httpUrl(v: unknown): string | null {
  if (typeof v !== 'string' || v.length > 1000) return null;
  try { return /^https?:$/.test(new URL(v).protocol) ? v : null; } catch { return null; }
}

// ---------- Konto ----------
meRoutes.get('/me', async (c) => {
  const a = auth(c);
  return c.json({ user: a.user, csrf: a.csrf ?? null, via: a.via, scopes: a.scopes });
});

meRoutes.patch('/me', async (c) => {
  const a = requireScope(c, 'write');
  const b = await parseBody(c, z.object({
    name: z.string().trim().min(1).max(60).optional(),
    lang: z.enum(['de', 'en']).optional(),
    theme: z.enum(['system', 'light', 'dark']).optional(),
    notifyPush: z.boolean().optional(),
    notifyDigest: z.boolean().optional(),
    defaultListId: z.string().max(40).nullable().optional(),
  }));
  const map: Record<string, unknown> = {
    name: b.name, lang: b.lang, theme: b.theme,
    notify_push: b.notifyPush === undefined ? undefined : +b.notifyPush,
    notify_digest: b.notifyDigest === undefined ? undefined : +b.notifyDigest,
    default_list_id: b.defaultListId,
  };
  const keys = Object.keys(map).filter((k) => map[k] !== undefined);
  if (keys.length) await c.env.DB.prepare(`UPDATE users SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).bind(...keys.map((k) => map[k]), a.user.id).run();
  return c.json({ ok: true });
});

meRoutes.post('/me/password', async (c) => {
  const a = auth(c);
  if (a.via !== 'session') throw new HttpError(403, 'session_only', 'Nur in der App möglich');
  const b = await parseBody(c, z.object({ current: z.string().max(200), next: z.string().min(PASSWORD_MIN).max(200) }));
  const row = await c.env.DB.prepare('SELECT password_hash FROM users WHERE id = ?').bind(a.user.id).first<{ password_hash: string }>();
  if (!row || !(await verifyPassword(b.current, row.password_hash))) throw new HttpError(400, 'wrong_password', 'Das aktuelle Passwort stimmt nicht');
  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE users SET password_hash = ? WHERE id = ?').bind(await hashPassword(b.next), a.user.id),
    c.env.DB.prepare('DELETE FROM sessions WHERE user_id = ? AND id != ?').bind(a.user.id, a.sessionId ?? ''),
  ]);
  await audit(c.env, a.user.id, 'password_changed', a.user.id, undefined, clientIp(c.req.raw));
  return c.json({ ok: true });
});

/** Nur in der App (Browser-Sitzung), nicht mit API-Tokens: Sitzungen, Push-Geräte, Bestätigungs-Mails. */
function sessionOnly(c: Parameters<typeof auth>[0]) {
  const a = auth(c);
  if (a.via !== 'session') throw new HttpError(403, 'session_only', 'Nur in der App möglich');
  return a;
}

meRoutes.post('/me/resend-verification', async (c) => {
  const a = sessionOnly(c);
  await rateLimit(c.env, `verify-mail:${a.user.id}`, 3, 3600_000);
  const r = await sendVerification(c.env, c.req.raw, a.user.id, a.user.email, a.user.name);
  return c.json({ sent: r.sent });
});

meRoutes.get('/me/sessions', async (c) => {
  const a = sessionOnly(c);
  const { results } = await c.env.DB.prepare('SELECT id, user_agent, created_at, expires_at FROM sessions WHERE user_id = ? ORDER BY created_at DESC').bind(a.user.id).all<any>();
  return c.json({ sessions: results.map((s) => ({ id: s.id.slice(0, 8), current: s.id === a.sessionId, userAgent: s.user_agent, createdAt: s.created_at })) });
});

meRoutes.post('/me/logout-others', async (c) => {
  // mit einem Token aufgerufen, wäre sessionId leer und es würden ALLE Sitzungen beendet
  const a = sessionOnly(c);
  await c.env.DB.prepare('DELETE FROM sessions WHERE user_id = ? AND id != ?').bind(a.user.id, a.sessionId ?? '').run();
  return c.json({ ok: true });
});

/** DSGVO: vollständiger Datenexport als JSON */
meRoutes.get('/me/export', async (c) => {
  const a = requireScope(c, 'read');
  const uid = a.user.id;
  const q = (sql: string) => c.env.DB.prepare(sql).bind(uid).all().then((r) => r.results);
  const [lists, recipes, meals, cards, stores, learned, purchases, tokens] = await Promise.all([
    q('SELECT l.* FROM lists l JOIN list_members m ON m.list_id = l.id WHERE m.user_id = ?'),
    q('SELECT * FROM recipes WHERE owner_id = ?'),
    q('SELECT * FROM meal_plan WHERE user_id = ?'),
    q('SELECT * FROM loyalty_cards WHERE user_id = ?'),
    q('SELECT * FROM stores WHERE user_id = ?'),
    q('SELECT * FROM learned_terms WHERE user_id = ?'),
    q('SELECT * FROM purchases WHERE user_id = ?'),
    q('SELECT id, name, prefix, scopes, created_at, last_used_at, revoked FROM api_tokens WHERE user_id = ?'),
  ]);
  const items: Record<string, unknown[]> = {};
  for (const l of lists as Array<{ id: string }>) items[l.id] = (await c.env.DB.prepare('SELECT * FROM list_items WHERE list_id = ?').bind(l.id).all()).results;
  c.header('content-disposition', `attachment; filename="kiepe-export-${new Date().toISOString().slice(0, 10)}.json"`);
  return c.json({ format: 'kiepe-export', version: 1, exportedAt: new Date().toISOString(), user: a.user, lists, items, recipes, mealPlan: meals, loyaltyCards: cards, stores, learnedTerms: learned, purchases, apiTokens: tokens });
});

/** Import einer Kiepe-Exportdatei (Listen, Rezepte, Karten) */
meRoutes.post('/me/import', async (c) => {
  const a = requireScope(c, 'write');
  const data = await c.req.json<any>().catch(() => null);
  if (!data || data.format !== 'kiepe-export') throw new HttpError(400, 'bad_format', 'Das ist keine Kiepe-Exportdatei');
  let lists = 0, recipes = 0, cards = 0;
  for (const l of (data.lists ?? []).slice(0, 50)) {
    const id = await createList(c.env, a.user, { name: String(l.name ?? 'Import').slice(0, 60), kind: ['shopping', 'pantry', 'template'].includes(l.kind) ? l.kind : 'shopping' });
    const its = (data.items?.[l.id] ?? []).slice(0, 500).map((i: any) => ({ name: String(i.name).slice(0, 120), catalogId: i.catalog_id ?? null, icon: i.icon ?? null, category: i.category ?? null, spec: String(i.spec ?? '').slice(0, 200) }));
    if (its.length) await addItems(c.env, a.user, id, its, 'import');
    lists++;
  }
  const strList = (v: unknown, max: number, len: number): string => {
    let arr: unknown = v;
    if (typeof v === 'string') { try { arr = JSON.parse(v); } catch { arr = []; } }
    return JSON.stringify(Array.isArray(arr) ? arr.slice(0, max).map((x) => String(x).slice(0, len)) : []);
  };
  for (const r of (data.recipes ?? []).slice(0, 500)) {
    await c.env.DB.prepare('INSERT INTO recipes (id, owner_id, title, source_url, image_url, servings, ingredients, instructions, tags, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(randomId(), a.user.id, String(r.title ?? 'Rezept').slice(0, 200), httpUrl(r.source_url), httpUrl(r.image_url), Math.min(99, Math.max(1, Number(r.servings) || 2)), strList(r.ingredients, 200, 300), String(r.instructions ?? '').slice(0, 20000), strList(r.tags, 20, 40), now(), now()).run();
    recipes++;
  }
  for (const k of (data.loyaltyCards ?? []).slice(0, 100)) {
    const color = /^#[0-9a-fA-F]{6}$/.test(String(k.color)) ? String(k.color) : '#2f6b4f';
    await c.env.DB.prepare('INSERT INTO loyalty_cards (id, user_id, name, code, format, color, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(randomId(), a.user.id, String(k.name ?? 'Karte').slice(0, 60), String(k.code ?? '').slice(0, 200), ['ean13', 'code128', 'qr'].includes(k.format) ? k.format : 'code128', color, String(k.note ?? '').slice(0, 200), now()).run();
    cards++;
  }
  return c.json({ lists, recipes, cards });
});

/** Konto löschen (mit Passwortbestätigung). Listen, die anderen gehören, bleiben erhalten. */
meRoutes.post('/me/delete', async (c) => {
  const a = auth(c);
  if (a.via !== 'session') throw new HttpError(403, 'session_only', 'Nur in der App möglich');
  const b = await parseBody(c, z.object({ password: z.string().max(200) }));
  const row = await c.env.DB.prepare('SELECT password_hash, role FROM users WHERE id = ?').bind(a.user.id).first<{ password_hash: string; role: string }>();
  if (!row || !(await verifyPassword(b.password, row.password_hash))) throw new HttpError(400, 'wrong_password', 'Das Passwort stimmt nicht');
  if (row.role === 'admin') {
    const admins = await c.env.DB.prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'admin' AND disabled = 0").first<{ n: number }>();
    if ((admins?.n ?? 0) < 2) throw new HttpError(400, 'last_admin', 'Du bist der einzige Admin. Ernenne zuerst jemand anderen.');
  }
  // gemeinsame Listen an das nächste Mitglied übergeben
  await transferOwnedLists(c.env, a.user.id);
  await c.env.DB.prepare('DELETE FROM users WHERE id = ?').bind(a.user.id).run();
  await audit(c.env, null, 'account_deleted', a.user.id, { email: a.user.email }, clientIp(c.req.raw));
  await destroySession(c);
  return c.json({ ok: true });
});

meRoutes.post('/invites/:code/accept', async (c) => {
  const a = auth(c);
  const inv = await c.env.DB.prepare('SELECT * FROM invites WHERE code = ?').bind(c.req.param('code')).first<any>();
  if (!inv || inv.revoked || (inv.expires_at && inv.expires_at < now()) || inv.uses >= inv.max_uses || !inv.list_id) throw new HttpError(404, 'invalid_invite', 'Diese Einladung ist abgelaufen oder ungültig');
  // persönliche Einladungen (mit E-Mail) gelten nur für genau dieses Konto
  if (inv.email && inv.email !== a.user.email.toLowerCase()) throw new HttpError(403, 'invite_email', 'Diese Einladung gilt für eine andere E-Mail-Adresse');
  await c.env.DB.batch([
    c.env.DB.prepare('INSERT OR IGNORE INTO list_members (list_id, user_id, role, joined_at) VALUES (?, ?, ?, ?)').bind(inv.list_id, a.user.id, inv.list_role ?? 'editor', now()),
    c.env.DB.prepare('UPDATE invites SET uses = uses + 1 WHERE id = ?').bind(inv.id),
  ]);
  await logActivity(c.env, inv.list_id, a.user.id, 'member_joined', { name: a.user.name });
  return c.json({ listId: inv.list_id });
});

// ---------- Katalog (Admin-Änderungen für den Client) ----------
meRoutes.get('/catalog/overrides', async (c) => {
  auth(c);
  const o = await catalogOverrides(c.env);
  c.header('cache-control', 'private, max-age=60');
  return c.json(o);
});

meRoutes.get('/catalog/search', async (c) => {
  requireScope(c, 'read');
  const { matcher } = await loadCatalog(c.env);
  const q = c.req.query('q') ?? '';
  return c.json({ results: matcher.search(q, 20).map((r) => ({ id: r.item.id, de: r.item.de, en: r.item.en, category: r.item.c, icon: r.item.i, score: Math.round(r.score * 100) / 100, reason: r.reason })) });
});

// ---------- Gelernte Begriffe ----------
meRoutes.get('/learned', async (c) => {
  const a = requireScope(c, 'read');
  const { results } = await c.env.DB.prepare('SELECT term, catalog_id, name, icon, category, uses FROM learned_terms WHERE user_id = ? ORDER BY uses DESC LIMIT 2000').bind(a.user.id).all();
  const usage = await c.env.DB.prepare('SELECT catalog_id, COUNT(*) AS n FROM purchases WHERE user_id = ? AND catalog_id IS NOT NULL GROUP BY catalog_id').bind(a.user.id).all<{ catalog_id: string; n: number }>();
  // eigene Artikel, die nicht im Katalog stehen: alles, was dieses Konto je auf einer Liste hatte oder gekauft hat
  const own = await c.env.DB.prepare(
    `SELECT name, icon, category, COUNT(*) AS n FROM (
       SELECT li.name AS name, li.icon AS icon, li.category AS category FROM list_items li JOIN list_members m ON m.list_id = li.list_id WHERE m.user_id = ? AND li.catalog_id IS NULL
       UNION ALL
       SELECT p.name AS name, NULL AS icon, p.category AS category FROM purchases p WHERE p.user_id = ? AND p.catalog_id IS NULL
     ) GROUP BY lower(name) ORDER BY n DESC LIMIT 1500`,
  ).bind(a.user.id, a.user.id).all<{ name: string; icon: string | null; category: string | null; n: number }>();
  return c.json({ terms: results, own: own.results, usage: Object.fromEntries(usage.results.map((u) => [u.catalog_id, u.n])) });
});

meRoutes.post('/learned', async (c) => {
  const a = requireScope(c, 'write');
  const b = await parseBody(c, z.object({ term: z.string().min(1).max(120), catalogId: z.string().max(80).nullable().optional(), name: z.string().max(120).optional(), icon: z.string().max(60).optional(), category: z.string().max(40).optional() }));
  const term = normalize(b.term);
  if (!term) throw new HttpError(400, 'empty', 'Leerer Begriff');
  await c.env.DB.prepare(
    `INSERT INTO learned_terms (user_id, term, catalog_id, name, icon, category, uses, updated_at) VALUES (?, ?, ?, ?, ?, ?, 1, ?)
     ON CONFLICT(user_id, term) DO UPDATE SET catalog_id = excluded.catalog_id, name = COALESCE(excluded.name, name), icon = COALESCE(excluded.icon, icon), category = COALESCE(excluded.category, category), uses = uses + 1, updated_at = excluded.updated_at`,
  ).bind(a.user.id, term, b.catalogId ?? null, b.name ?? null, b.icon ?? null, b.category ?? null, now()).run();
  return c.json({ ok: true });
});

meRoutes.delete('/learned/:term', async (c) => {
  const a = requireScope(c, 'write');
  await c.env.DB.prepare('DELETE FROM learned_terms WHERE user_id = ? AND term = ?').bind(a.user.id, normalize(c.req.param('term'))).run();
  return c.json({ ok: true });
});

// ---------- Rezepte ----------
const recipeSchema = z.object({
  title: z.string().trim().min(1).max(200),
  servings: z.number().int().min(1).max(99).default(2),
  ingredients: z.array(z.string().max(300)).max(200).default([]),
  instructions: z.string().max(20000).default(''),
  // nur http(s): z.url() allein ließe auch javascript:-Adressen durch (XSS über den Quellen-Link)
  sourceUrl: z.url({ protocol: /^https?$/ }).max(1000).nullable().optional(),
  imageUrl: z.url({ protocol: /^https?$/ }).max(1000).nullable().optional(),
  tags: z.array(z.string().max(40)).max(20).default([]),
});
const serializeRecipe = (r: any) => ({ id: r.id, title: r.title, servings: r.servings, ingredients: JSON.parse(r.ingredients), instructions: r.instructions, sourceUrl: r.source_url, imageUrl: r.image_url, tags: JSON.parse(r.tags), createdAt: r.created_at, updatedAt: r.updated_at });

meRoutes.get('/recipes', async (c) => {
  const a = requireScope(c, 'read');
  const { results } = await c.env.DB.prepare('SELECT * FROM recipes WHERE owner_id = ? ORDER BY updated_at DESC').bind(a.user.id).all();
  return c.json({ recipes: results.map(serializeRecipe) });
});

meRoutes.post('/recipes/import', async (c) => {
  const a = requireScope(c, 'write');
  await rateLimit(c.env, `recipe-import:${a.user.id}`, 30, 3600_000);
  const b = await parseBody(c, z.object({ url: z.url({ protocol: /^https?$/ }).max(1000) }));
  return c.json({ recipe: await importRecipe(b.url) });
});

meRoutes.post('/recipes', async (c) => {
  const a = requireScope(c, 'write');
  const b = await parseBody(c, recipeSchema);
  const id = randomId();
  await c.env.DB.prepare('INSERT INTO recipes (id, owner_id, title, source_url, image_url, servings, ingredients, instructions, tags, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(id, a.user.id, b.title, b.sourceUrl ?? null, b.imageUrl ?? null, b.servings, JSON.stringify(b.ingredients), b.instructions, JSON.stringify(b.tags), now(), now()).run();
  return c.json({ recipe: serializeRecipe(await c.env.DB.prepare('SELECT * FROM recipes WHERE id = ?').bind(id).first()) }, 201);
});

meRoutes.get('/recipes/:id', async (c) => {
  const a = requireScope(c, 'read');
  const r = await c.env.DB.prepare('SELECT * FROM recipes WHERE id = ? AND owner_id = ?').bind(c.req.param('id'), a.user.id).first();
  if (!r) throw new HttpError(404, 'not_found', 'Rezept nicht gefunden');
  return c.json({ recipe: serializeRecipe(r) });
});

meRoutes.patch('/recipes/:id', async (c) => {
  const a = requireScope(c, 'write');
  const b = await parseBody(c, recipeSchema.partial());
  const map: Record<string, unknown> = {
    title: b.title, servings: b.servings, ingredients: b.ingredients && JSON.stringify(b.ingredients), instructions: b.instructions,
    source_url: b.sourceUrl, image_url: b.imageUrl, tags: b.tags && JSON.stringify(b.tags),
  };
  const keys = Object.keys(map).filter((k) => map[k] !== undefined);
  const r = await c.env.DB.prepare(`UPDATE recipes SET ${[...keys.map((k) => `${k} = ?`), 'updated_at = ?'].join(', ')} WHERE id = ? AND owner_id = ?`).bind(...keys.map((k) => map[k]), now(), c.req.param('id'), a.user.id).run();
  if (!r.meta.changes) throw new HttpError(404, 'not_found', 'Rezept nicht gefunden');
  return c.json({ ok: true });
});

meRoutes.delete('/recipes/:id', async (c) => {
  const a = requireScope(c, 'write');
  await c.env.DB.prepare('DELETE FROM recipes WHERE id = ? AND owner_id = ?').bind(c.req.param('id'), a.user.id).run();
  return c.json({ ok: true });
});

/** Zutaten (skaliert) auf eine Liste setzen */
export async function recipeToList(env: AppEnv['Bindings'], user: any, recipeId: string, listId: string, servings?: number, only?: number[]) {
  const r = await env.DB.prepare('SELECT * FROM recipes WHERE id = ? AND owner_id = ?').bind(recipeId, user.id).first<any>();
  if (!r) throw new HttpError(404, 'not_found', 'Rezept nicht gefunden');
  await requireListRole(env, user.id, listId, 'editor');
  const { matcher } = await loadCatalog(env);
  const factor = servings ? servings / (r.servings || 1) : 1;
  const ingredients: string[] = JSON.parse(r.ingredients);
  const picked = ingredients.filter((_, i) => !only || only.includes(i));
  const items = picked.map((text) => {
    const p = parseEntry(text, matcher);
    const spec = [scaleEntry(p, factor), p.note].filter(Boolean).join(' · ');
    return { name: p.name, catalogId: p.item?.id ?? null, icon: p.item?.i ?? p.hint?.i ?? null, category: p.item?.c ?? p.hint?.c ?? null, spec: [spec, `für ${r.title}`].filter(Boolean).join(' · ').slice(0, 200) };
  });
  return addItems(env, user, listId, items, 'recipe');
}

meRoutes.post('/recipes/:id/to-list', async (c) => {
  const a = requireScope(c, 'write');
  const b = await parseBody(c, z.object({ listId: z.string().max(40), servings: z.number().int().min(1).max(99).optional(), only: z.array(z.number().int().min(0)).max(200).optional() }));
  const items = await recipeToList(c.env, a.user, c.req.param('id'), b.listId, b.servings, b.only);
  return c.json({ added: items.length });
});

// ---------- Essensplan ----------
meRoutes.get('/mealplan', async (c) => {
  const a = requireScope(c, 'read');
  const from = c.req.query('from') ?? '0000-00-00';
  const to = c.req.query('to') ?? '9999-99-99';
  const { results } = await c.env.DB.prepare('SELECT * FROM meal_plan WHERE user_id = ? AND day >= ? AND day <= ? ORDER BY day, slot').bind(a.user.id, from, to).all<any>();
  return c.json({ entries: results.map((m) => ({ id: m.id, day: m.day, slot: m.slot, recipeId: m.recipe_id, title: m.title, servings: m.servings })) });
});

meRoutes.post('/mealplan', async (c) => {
  const a = requireScope(c, 'write');
  const b = await parseBody(c, z.object({ day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), slot: z.enum(['breakfast', 'lunch', 'dinner', 'snack']).default('dinner'), recipeId: z.string().max(40).nullable().optional(), title: z.string().trim().max(200).optional(), servings: z.number().int().min(1).max(99).default(2) }));
  let title = b.title;
  if (b.recipeId) {
    const r = await c.env.DB.prepare('SELECT title FROM recipes WHERE id = ? AND owner_id = ?').bind(b.recipeId, a.user.id).first<{ title: string }>();
    if (!r) throw new HttpError(404, 'not_found', 'Rezept nicht gefunden');
    title = title || r.title;
  }
  if (!title) throw new HttpError(400, 'validation', 'Titel fehlt');
  const id = randomId();
  await c.env.DB.prepare('INSERT INTO meal_plan (id, user_id, day, slot, recipe_id, title, servings, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').bind(id, a.user.id, b.day, b.slot, b.recipeId ?? null, title, b.servings, now()).run();
  return c.json({ id }, 201);
});

meRoutes.delete('/mealplan/:id', async (c) => {
  const a = requireScope(c, 'write');
  await c.env.DB.prepare('DELETE FROM meal_plan WHERE id = ? AND user_id = ?').bind(c.req.param('id'), a.user.id).run();
  return c.json({ ok: true });
});

meRoutes.post('/mealplan/to-list', async (c) => {
  const a = requireScope(c, 'write');
  const b = await parseBody(c, z.object({ listId: z.string().max(40), from: z.string(), to: z.string() }));
  const { results } = await c.env.DB.prepare('SELECT * FROM meal_plan WHERE user_id = ? AND day >= ? AND day <= ? AND recipe_id IS NOT NULL').bind(a.user.id, b.from, b.to).all<any>();
  let added = 0;
  for (const m of results) added += (await recipeToList(c.env, a.user, m.recipe_id, b.listId, m.servings)).length;
  return c.json({ added, meals: results.length });
});

// ---------- Kundenkarten ----------
const cardSchema = z.object({
  name: z.string().trim().min(1).max(60),
  code: z.string().trim().min(1).max(200),
  format: z.enum(['ean13', 'code128', 'qr']),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).default('#2f6b4f'),
  note: z.string().max(200).default(''),
});
meRoutes.get('/cards', async (c) => {
  const a = requireScope(c, 'read');
  const { results } = await c.env.DB.prepare('SELECT id, name, code, format, color, note, created_at FROM loyalty_cards WHERE user_id = ? ORDER BY name').bind(a.user.id).all();
  return c.json({ cards: results });
});
meRoutes.post('/cards', async (c) => {
  const a = requireScope(c, 'write');
  const b = await parseBody(c, cardSchema);
  if (b.format === 'ean13' && !/^\d{12,13}$/.test(b.code)) throw new HttpError(400, 'validation', 'EAN-13 braucht 12 oder 13 Ziffern');
  const id = randomId();
  await c.env.DB.prepare('INSERT INTO loyalty_cards (id, user_id, name, code, format, color, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').bind(id, a.user.id, b.name, b.code, b.format, b.color, b.note, now()).run();
  return c.json({ id }, 201);
});
meRoutes.patch('/cards/:id', async (c) => {
  const a = requireScope(c, 'write');
  const b = await parseBody(c, cardSchema.partial());
  const keys = Object.keys(b).filter((k) => (b as any)[k] !== undefined);
  if (keys.length) await c.env.DB.prepare(`UPDATE loyalty_cards SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ? AND user_id = ?`).bind(...keys.map((k) => (b as any)[k]), c.req.param('id'), a.user.id).run();
  return c.json({ ok: true });
});
meRoutes.delete('/cards/:id', async (c) => {
  const a = requireScope(c, 'write');
  await c.env.DB.prepare('DELETE FROM loyalty_cards WHERE id = ? AND user_id = ?').bind(c.req.param('id'), a.user.id).run();
  return c.json({ ok: true });
});

// ---------- Geschäfte (Gang-Reihenfolge) ----------
meRoutes.get('/stores', async (c) => {
  const a = requireScope(c, 'read');
  const { results } = await c.env.DB.prepare('SELECT id, name, section_order, learn FROM stores WHERE user_id = ? ORDER BY name').bind(a.user.id).all<StoreRow>();
  const stores = [];
  for (const s of results) {
    const o = await storeOrder(c.env, s);
    // sectionOrder: eigene Reihenfolge, learnedOrder: was Kiepe daraus und aus den Einkäufen macht
    stores.push({ id: s.id, name: s.name, sectionOrder: o.manual, learnedOrder: o.order, learn: o.learn, observations: o.observations });
  }
  return c.json({ stores });
});
meRoutes.post('/stores', async (c) => {
  const a = requireScope(c, 'write');
  const b = await parseBody(c, z.object({ name: z.string().trim().min(1).max(60), sectionOrder: z.array(z.string().max(40)).max(100).default([]) }));
  const id = randomId();
  await c.env.DB.prepare('INSERT INTO stores (id, user_id, name, section_order, created_at) VALUES (?, ?, ?, ?, ?)').bind(id, a.user.id, b.name, JSON.stringify(b.sectionOrder), now()).run();
  return c.json({ id }, 201);
});
meRoutes.patch('/stores/:id', async (c) => {
  const a = requireScope(c, 'write');
  const b = await parseBody(c, z.object({ name: z.string().trim().min(1).max(60).optional(), sectionOrder: z.array(z.string().max(40)).max(100).optional(), learn: z.boolean().optional() }));
  const id = c.req.param('id');
  const r = await c.env.DB.prepare('UPDATE stores SET name = COALESCE(?, name), section_order = COALESCE(?, section_order), learn = COALESCE(?, learn) WHERE id = ? AND user_id = ?')
    .bind(b.name ?? null, b.sectionOrder ? JSON.stringify(b.sectionOrder) : null, b.learn === undefined ? null : b.learn ? 1 : 0, id, a.user.id).run();
  // Eigene Reihenfolge gesetzt: die gilt jetzt, das Lernen beginnt von ihr aus neu (sonst würde es sie gleich wieder umsortieren)
  if (r.meta.changes && b.sectionOrder) await c.env.DB.prepare('DELETE FROM store_category_pairs WHERE store_id = ?').bind(id).run();
  return c.json({ ok: true });
});
/** Gelernte Reihenfolge vergessen */
meRoutes.delete('/stores/:id/learned', async (c) => {
  const a = requireScope(c, 'write');
  const id = c.req.param('id');
  const s = await c.env.DB.prepare('SELECT id FROM stores WHERE id = ? AND user_id = ?').bind(id, a.user.id).first();
  if (s) await c.env.DB.prepare('DELETE FROM store_category_pairs WHERE store_id = ?').bind(id).run();
  return c.json({ ok: true });
});
meRoutes.delete('/stores/:id', async (c) => {
  const a = requireScope(c, 'write');
  await c.env.DB.prepare('DELETE FROM stores WHERE id = ? AND user_id = ?').bind(c.req.param('id'), a.user.id).run();
  return c.json({ ok: true });
});

// ---------- Statistik ----------
meRoutes.get('/icons', async (c) => c.json({ icons: await listIcons(c.env, requireScope(c, 'read').user.id) }));
meRoutes.post('/icons', async (c) => {
  const a = requireScope(c, 'write');
  await rateLimit(c.env, `icon:${a.user.id}`, 60, 3600e3);
  const b = await parseBody(c, z.object({ label: z.string().trim().min(1).max(60), forName: z.string().trim().max(120).nullish(), svg: z.string().max(60000).optional(), base64: z.string().max(260000).optional(), mime: z.string().max(40).optional() }));
  return c.json(await createIcon(c.env, a.user.id, { ...b, source: a.via === 'session' ? 'app' : 'api' }), 201);
});
meRoutes.delete('/icons/:id', async (c) => { await deleteIcon(c.env, requireScope(c, 'write').user.id, c.req.param('id')); return c.json({ ok: true }); });
// Icons zurücksetzen: Vorschau, Ausführen (liefert die Sicherung für Rückgängig), Wiederherstellen
meRoutes.get('/icon-reset/preview', async (c) => c.json(await previewReset(c.env, requireScope(c, 'read').user.id)));
meRoutes.post('/icon-reset', async (c) => {
  const a = requireScope(c, 'write');
  const b = await parseBody(c, z.object({ itemIds: z.array(z.string().max(64)).max(2000).optional(), includeUncertain: z.boolean().optional(), includeManual: z.boolean().optional() }));
  return c.json(await resetIcons(c.env, a.user.id, b));
});
meRoutes.post('/icon-reset/restore', async (c) => {
  const a = requireScope(c, 'write');
  const b = await parseBody(c, z.object({ backup: z.array(z.object({ id: z.string().max(64), icon: z.string().max(60).nullable(), iconManual: z.number().int().min(0).max(1).nullable() })).max(5000) }));
  return c.json({ restored: await restoreIcons(c.env, a.user.id, b.backup) });
});
meRoutes.get('/repurchase', async (c) => {
  const a = requireScope(c, 'read');
  return c.json(await repurchase(c.env, a.user.id, { limit: Number(c.req.query('limit')) || undefined }));
});
meRoutes.get('/stats', async (c) => {
  const a = requireScope(c, 'read');
  const uid = a.user.id;
  const listIds = (await c.env.DB.prepare('SELECT list_id FROM list_members WHERE user_id = ?').bind(uid).all<{ list_id: string }>()).results.map((r) => r.list_id);
  if (!listIds.length) return c.json({ top: [], months: [], categories: [], spend: [], total: 0 });
  const ph = listIds.map(() => '?').join(',');
  const since = now() - 365 * 864e5;
  const [top, months, cats, spend, total] = await Promise.all([
    c.env.DB.prepare(`SELECT name, COUNT(*) AS n, MAX(purchased_at) AS last FROM purchases WHERE list_id IN (${ph}) AND purchased_at > ? GROUP BY name ORDER BY n DESC LIMIT 15`).bind(...listIds, since).all(),
    c.env.DB.prepare(`SELECT strftime('%Y-%m', purchased_at / 1000, 'unixepoch') AS month, COUNT(*) AS n, SUM(COALESCE(price_cents, 0)) AS cents FROM purchases WHERE list_id IN (${ph}) AND purchased_at > ? GROUP BY month ORDER BY month`).bind(...listIds, since).all(),
    c.env.DB.prepare(`SELECT COALESCE(category, 'other') AS category, COUNT(*) AS n FROM purchases WHERE list_id IN (${ph}) AND purchased_at > ? GROUP BY category ORDER BY n DESC`).bind(...listIds, since).all(),
    c.env.DB.prepare(`SELECT l.id, l.name, l.budget_cents, SUM(COALESCE(p.price_cents, 0)) AS cents FROM lists l LEFT JOIN purchases p ON p.list_id = l.id AND p.purchased_at > ? WHERE l.id IN (${ph}) GROUP BY l.id`).bind(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1), ...listIds).all(),
    c.env.DB.prepare(`SELECT COUNT(*) AS n FROM purchases WHERE list_id IN (${ph})`).bind(...listIds).first<{ n: number }>(),
  ]);
  return c.json({ top: top.results, months: months.results, categories: cats.results, spend: spend.results, total: total?.n ?? 0 });
});

// ---------- API-Tokens ----------
meRoutes.get('/tokens', async (c) => {
  const a = auth(c);
  if (a.via !== 'session') throw new HttpError(403, 'session_only', 'Nur in der App möglich');
  const { results } = await c.env.DB.prepare('SELECT id, name, prefix, scopes, created_at, last_used_at, expires_at, revoked FROM api_tokens WHERE user_id = ? ORDER BY created_at DESC').bind(a.user.id).all();
  return c.json({ tokens: results });
});
meRoutes.post('/tokens', async (c) => {
  const a = auth(c);
  if (a.via !== 'session') throw new HttpError(403, 'session_only', 'Nur in der App möglich');
  const b = await parseBody(c, z.object({ name: z.string().trim().min(1).max(60), scopes: z.array(z.enum(['read', 'write'])).min(1), days: z.number().int().min(1).max(3650).nullable().optional() }));
  const token = `kp_${randomId(36)}`;
  const id = randomId();
  await c.env.DB.prepare('INSERT INTO api_tokens (id, user_id, name, token_hash, prefix, scopes, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(id, a.user.id, b.name, await sha256(token), token.slice(0, 10), b.scopes.join(','), now(), b.days ? now() + b.days * 864e5 : null).run();
  await audit(c.env, a.user.id, 'token_created', id, { name: b.name, scopes: b.scopes }, clientIp(c.req.raw));
  return c.json({ id, token }, 201);
});
meRoutes.delete('/tokens/:id', async (c) => {
  const a = auth(c);
  if (a.via !== 'session') throw new HttpError(403, 'session_only', 'Nur in der App möglich');
  await c.env.DB.prepare('UPDATE api_tokens SET revoked = 1 WHERE id = ? AND user_id = ?').bind(c.req.param('id'), a.user.id).run();
  await audit(c.env, a.user.id, 'token_revoked', c.req.param('id'));
  return c.json({ ok: true });
});

// ---------- Push ----------
meRoutes.get('/push/key', async (c) => c.json({ publicKey: (await getVapidKeys(c.env)).publicKey }));
meRoutes.post('/push/subscribe', async (c) => {
  // mit einem (Lese-)Token könnte sonst jemand die Benachrichtigungen des Kontos auf ein eigenes Gerät umleiten
  const a = sessionOnly(c);
  const b = await parseBody(c, z.object({ endpoint: z.url({ protocol: /^https$/ }).max(1000), keys: z.object({ p256dh: z.string().max(200), auth: z.string().max(100) }) }));
  await c.env.DB.prepare('INSERT INTO push_subscriptions (id, user_id, endpoint, p256dh, auth, created_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(endpoint) DO UPDATE SET user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth')
    .bind(randomId(), a.user.id, b.endpoint, b.keys.p256dh, b.keys.auth, now()).run();
  return c.json({ ok: true });
});
meRoutes.post('/push/unsubscribe', async (c) => {
  const a = sessionOnly(c);
  const b = await parseBody(c, z.object({ endpoint: z.string().max(1000) }));
  await c.env.DB.prepare('DELETE FROM push_subscriptions WHERE endpoint = ? AND user_id = ?').bind(b.endpoint, a.user.id).run();
  return c.json({ ok: true });
});
meRoutes.post('/push/test', async (c) => {
  const a = sessionOnly(c);
  await rateLimit(c.env, `push-test:${a.user.id}`, 10, 600_000);
  const n = await pushToUsers(c.env, [a.user.id], { title: 'Kiepe', body: 'So sehen Benachrichtigungen aus.', url: '/' });
  return c.json({ sent: n });
});

// ---------- Fotos ----------
const MAX_PHOTO = 1_500_000;
meRoutes.post('/photos', async (c) => {
  const a = requireScope(c, 'write');
  await rateLimit(c.env, `photo:${a.user.id}`, 60, 3600_000);
  const mime = c.req.header('content-type') ?? '';
  if (!/^image\/(jpeg|png|webp|gif)$/.test(mime)) throw new HttpError(415, 'unsupported', 'Nur JPEG, PNG, WebP oder GIF');
  const buf = await c.req.arrayBuffer();
  if (buf.byteLength > MAX_PHOTO) throw new HttpError(413, 'too_large', 'Das Foto ist zu groß (max. 1,5 MB)');
  const id = randomId(20);
  if (c.env.PHOTOS) {
    await c.env.PHOTOS.put(`photos/${id}`, buf, { httpMetadata: { contentType: mime } });
    await c.env.DB.prepare('INSERT INTO photos (id, user_id, mime, data, r2, created_at) VALUES (?, ?, ?, NULL, 1, ?)').bind(id, a.user.id, mime, now()).run();
  } else {
    let s = '';
    const bytes = new Uint8Array(buf);
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    await c.env.DB.prepare('INSERT INTO photos (id, user_id, mime, data, r2, created_at) VALUES (?, ?, ?, ?, 0, ?)').bind(id, a.user.id, mime, btoa(s), now()).run();
  }
  return c.json({ id }, 201);
});
meRoutes.get('/photos/:id', async (c) => {
  const a = requireScope(c, 'read');
  const id = c.req.param('id');
  // Zugriff: eigenes Foto oder Foto an einem Artikel einer Liste, in der man Mitglied ist
  const p = await c.env.DB.prepare(
    `SELECT p.* FROM photos p WHERE p.id = ? AND (p.user_id = ? OR EXISTS (SELECT 1 FROM list_items i JOIN list_members m ON m.list_id = i.list_id WHERE i.photo_id = p.id AND m.user_id = ?))`,
  ).bind(id, a.user.id, a.user.id).first<{ mime: string; data: string | null; r2: number }>();
  if (!p) throw new HttpError(404, 'not_found', 'Foto nicht gefunden');
  const headers = { 'content-type': p.mime, 'cache-control': 'private, max-age=31536000, immutable' };
  if (p.r2 && c.env.PHOTOS) {
    const obj = await c.env.PHOTOS.get(`photos/${id}`);
    if (!obj) throw new HttpError(404, 'not_found', 'Foto nicht gefunden');
    return new Response(obj.body, { headers });
  }
  const bin = atob(p.data ?? '');
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Response(bytes, { headers });
});
