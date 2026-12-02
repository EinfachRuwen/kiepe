// Rezept-Extras: KI (Foto/PDF, Nährwerte, Übersetzen), weitere Fotos, Kommentare, Rezept-Feeds, Kalender-Abo, Haushalt.
import { Hono } from 'hono';
import { z } from 'zod';
import type { Context } from 'hono';
import type { AppEnv, Env } from '../env';
import { auth, requireScope } from '../auth';
import { rateLimit } from '../db';
import { HttpError, baseUrl, escapeHtml, now, randomId, sha256 } from '../util';
import { parseBody } from '../validate';
import { recipeFor, serializeRecipe } from '../recipebook';
import { deletePhoto, photoResponse, storePhoto } from '../photos';
import { assertPublicUrl, FETCH_HEADERS } from '../net';
import { estimateNutrition, generateImage, hasAI, scanRecipe, translateRecipe, type Meter } from '../ai';
import { imageQuota, recordUsage } from '../aiusage';
import { decodeEntities, cleanText, httpUrlOrNull } from '../../shared/recipe/model';
import { makeAheadStep } from '../../shared/recipe/steps';
import type { RecipeData } from '../../shared/recipe/model';

export const extraRoutes = new Hono<AppEnv>();

// ---------- KI ----------
extraRoutes.get('/ai', async (c) => {
  const a = auth(c);
  const on = hasAI(c.env);
  return c.json({ enabled: on, images: on ? await imageQuota(c.env, a.user) : null });
});

/** Verbrauch auch bei Fehlern mitzählen (die Neurons sind dann trotzdem weg). */
async function metered<T>(env: Env, userId: string, kind: 'scan' | 'nutrition' | 'translate', run: (m: Meter) => Promise<T>): Promise<T> {
  const m: Meter = { neurons: 0 };
  try { return await run(m); } finally { await recordUsage(env, userId, kind, m.neurons); }
}

extraRoutes.post('/recipes/scan', async (c) => {
  const a = requireScope(c, 'write');
  await rateLimit(c.env, `ai-scan:${a.user.id}`, 60, 3600_000);
  const b = await parseBody(c, z.object({ images: z.array(z.string().max(3_000_000)).max(4).optional(), pdf: z.string().max(14_000_000).optional(), text: z.string().max(30_000).optional() }));
  const pdf = b.pdf ? Uint8Array.from(atob(b.pdf.replace(/^data:[^,]+,/, '')), (ch) => ch.charCodeAt(0)) : undefined;
  return c.json({ recipe: await metered(c.env, a.user.id, 'scan', (m) => scanRecipe(c.env, { images: b.images, pdf, text: b.text }, m)) });
});

extraRoutes.post('/recipes/:id/nutrition', async (c) => {
  const a = requireScope(c, 'write');
  await rateLimit(c.env, `ai-nutri:${a.user.id}`, 60, 3600_000);
  const { row } = await recipeFor(c.env, a.user.id, c.req.param('id'), 'editor');
  const r = serializeRecipe(row);
  const nutrition = { ...(await metered(c.env, a.user.id, 'nutrition', (m) => estimateNutrition(c.env, r, m))), servingSize: r.servings ? `1 von ${r.servings}` : undefined };
  await c.env.DB.prepare('UPDATE recipes SET nutrition = ?, updated_at = ? WHERE id = ?').bind(JSON.stringify(nutrition), now(), row.id).run();
  return c.json({ nutrition });
});

extraRoutes.post('/recipes/:id/translate', async (c) => {
  const a = requireScope(c, 'write');
  await rateLimit(c.env, `ai-translate:${a.user.id}`, 30, 3600_000);
  const b = await parseBody(c, z.object({ lang: z.enum(['de', 'en']) }));
  const { row } = await recipeFor(c.env, a.user.id, c.req.param('id'), 'viewer');
  return c.json({ recipe: await metered(c.env, a.user.id, 'translate', (m) => translateRecipe(c.env, serializeRecipe(row) as unknown as RecipeData, b.lang, m)) });
});

// ---------- KI-Bilder ----------
extraRoutes.get('/ai/images', async (c) => {
  const a = auth(c);
  if (!hasAI(c.env)) return c.json({ enabled: false, unlimited: false, limit: 0, used: 0, remaining: 0, mode: 'auto', reason: 'off', resetsAt: 0 });
  return c.json(await imageQuota(c.env, a.user));
});

/** Bild erstellen (Icon, Rezeptfoto oder Produktfoto). Antwort: data:-URL, gespeichert wird erst beim Übernehmen. */
extraRoutes.post('/ai/image', async (c) => {
  try { return await aiImageRoute(c); } catch (e) {
    // Admins sehen auch unerwartete Fehler im Klartext (sonst nur „Da ist etwas schiefgelaufen“)
    if (e instanceof HttpError || auth(c).user.role !== 'admin') throw e;
    console.error('KI-Bild:', e);
    throw new HttpError(500, 'internal', `Interner Fehler: ${String((e as Error)?.message ?? e).slice(0, 300)}`);
  }
});

async function aiImageRoute(c: Context<AppEnv>) {
  const a = requireScope(c, 'write');
  const b = await parseBody(c, z.object({ kind: z.enum(['icon', 'recipe', 'photo']), subject: z.string().trim().min(1).max(200), details: z.string().max(1000).optional() }));
  if (!hasAI(c.env)) throw new HttpError(501, 'ai_off', 'Für KI-Bilder braucht Kiepe Workers AI (Block "ai" in wrangler.jsonc).');
  const q = await imageQuota(c.env, a.user);
  if (!q.enabled) throw new HttpError(403, 'ai_images_off', 'KI-Bilder sind auf dieser Kiepe ausgeschaltet.');
  if (!q.unlimited && !q.remaining) {
    throw new HttpError(429, 'ai_image_limit', q.reason === 'personal'
      ? `Du hast heute schon ${q.used} KI-Bilder erstellt. Morgen geht es weiter.`
      : 'Für heute sind die KI-Bilder dieser Kiepe aufgebraucht, damit das Freikontingent reicht. Morgen geht es weiter.');
  }
  // gegen schnelles Dauerfeuern, auch ohne Tageslimit
  if (!q.unlimited || a.user.role !== 'admin') await rateLimit(c.env, `ai-image:${a.user.id}`, 12, 600_000);
  // vorab zählen, damit gleichzeitige Anfragen das Limit nicht überholen, bei Fehlern wieder abziehen
  await recordUsage(c.env, a.user.id, 'image', 0, 1);
  const m: Meter = { neurons: 0 };
  try {
    const image = await generateImage(c.env, { kind: b.kind, subject: b.subject, details: b.details }, m, a.user.role === 'admin');
    return c.json({ image, quota: await imageQuota(c.env, a.user) });
  } catch (e) {
    await recordUsage(c.env, a.user.id, 'image', 0, -1);
    throw e;
  } finally {
    // Bild und Beschreibung getrennt buchen: „prompt“ zählt zum Bildbudget, aber nicht als Bild
    const img = m.imageNeurons ?? 0;
    if (m.neurons > 0) await recordUsage(c.env, a.user.id, 'image', img, 0);
    if (m.neurons - img > 0) await recordUsage(c.env, a.user.id, 'prompt', m.neurons - img, 0);
  }
}

// ---------- Weitere Fotos (Galerie und Schrittfotos) ----------
export async function recipePhotos(env: Env, recipeId: string) {
  const { results } = await env.DB.prepare('SELECT id, step FROM recipe_photos WHERE recipe_id = ? ORDER BY position, created_at').bind(recipeId).all<{ id: string; step: number | null }>();
  return results.map((p) => ({ id: p.id, step: p.step, url: `/api/recipe-photos/${p.id}` }));
}

extraRoutes.post('/recipes/:id/photos', async (c) => {
  const a = requireScope(c, 'write');
  await rateLimit(c.env, `recipe-img:${a.user.id}`, 3000, 3600_000);
  const { row } = await recipeFor(c.env, a.user.id, c.req.param('id'), 'editor');
  const count = await c.env.DB.prepare('SELECT COUNT(*) AS n FROM recipe_photos WHERE recipe_id = ?').bind(row.id).first<{ n: number }>();
  if ((count?.n ?? 0) >= 40) throw new HttpError(400, 'limit', 'Höchstens 40 Fotos pro Rezept');
  const step = Number(c.req.query('step'));
  const photoId = await storePhoto(c.env, a.user.id, await c.req.arrayBuffer(), 1_200_000);
  const id = randomId();
  await c.env.DB.prepare('INSERT INTO recipe_photos (id, recipe_id, photo_id, step, position, created_at) VALUES (?, ?, ?, ?, ?, ?)').bind(id, row.id, photoId, step > 0 ? step : null, (count?.n ?? 0) + 1, now()).run();
  return c.json({ id, url: `/api/recipe-photos/${id}` }, 201);
});

async function photoFor(env: Env, userId: string, id: string, min: 'viewer' | 'editor') {
  const p = await env.DB.prepare('SELECT * FROM recipe_photos WHERE id = ?').bind(id).first<{ id: string; recipe_id: string; photo_id: string }>();
  if (!p) throw new HttpError(404, 'not_found', 'Foto nicht gefunden');
  await recipeFor(env, userId, p.recipe_id, min);
  return p;
}
extraRoutes.get('/recipe-photos/:id', async (c) => {
  const a = requireScope(c, 'read');
  const p = await photoFor(c.env, a.user.id, c.req.param('id'), 'viewer');
  return photoResponse(c.env, p.photo_id);
});
extraRoutes.delete('/recipe-photos/:id', async (c) => {
  const a = requireScope(c, 'write');
  const p = await photoFor(c.env, a.user.id, c.req.param('id'), 'editor');
  await c.env.DB.prepare('DELETE FROM recipe_photos WHERE id = ?').bind(p.id).run();
  await deletePhoto(c.env, p.photo_id);
  return c.json({ ok: true });
});

// ---------- Kommentare ----------
export async function recipeComments(env: Env, recipeId: string) {
  const { results } = await env.DB.prepare('SELECT k.id, k.text, k.created_at, k.user_id, u.name FROM recipe_comments k LEFT JOIN users u ON u.id = k.user_id WHERE k.recipe_id = ? ORDER BY k.created_at').bind(recipeId).all<any>();
  return results.map((k) => ({ id: k.id, text: k.text, at: k.created_at, userId: k.user_id, by: k.name ?? null }));
}
extraRoutes.post('/recipes/:id/comments', async (c) => {
  const a = requireScope(c, 'write');
  await rateLimit(c.env, `comment:${a.user.id}`, 120, 3600_000);
  const b = await parseBody(c, z.object({ text: z.string().trim().min(1).max(2000) }));
  const { row } = await recipeFor(c.env, a.user.id, c.req.param('id'), 'viewer');
  const id = randomId();
  await c.env.DB.prepare('INSERT INTO recipe_comments (id, recipe_id, user_id, text, created_at) VALUES (?, ?, ?, ?, ?)').bind(id, row.id, a.user.id, b.text, now()).run();
  return c.json({ id }, 201);
});
extraRoutes.delete('/recipe-comments/:id', async (c) => {
  const a = requireScope(c, 'write');
  const k = await c.env.DB.prepare('SELECT * FROM recipe_comments WHERE id = ?').bind(c.req.param('id')).first<{ id: string; recipe_id: string; user_id: string | null }>();
  if (!k) throw new HttpError(404, 'not_found', 'Kommentar nicht gefunden');
  const { role } = await recipeFor(c.env, a.user.id, k.recipe_id, 'viewer');
  if (k.user_id !== a.user.id && role !== 'owner') throw new HttpError(403, 'forbidden', 'Nur eigene Kommentare');
  await c.env.DB.prepare('DELETE FROM recipe_comments WHERE id = ?').bind(k.id).run();
  return c.json({ ok: true });
});

// ---------- Rezept-Feeds (RSS/Atom von Blogs) ----------
interface FeedItem { title: string; link: string; image: string | null; date: number; feed: string }
const tag = (xml: string, name: string) => {
  const m = new RegExp(`<${name}\\b[^>]*>([\\s\\S]*?)</${name}>`, 'i').exec(xml);
  return m ? decodeEntities(m[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')).trim() : '';
};
export function parseFeed(xml: string, feedTitle = ''): { title: string; items: FeedItem[] } {
  const title = cleanText(tag(xml.replace(/<(item|entry)\b[\s\S]*$/i, ''), 'title'), 120) || feedTitle;
  const items: FeedItem[] = [];
  for (const m of xml.matchAll(/<(item|entry)\b[\s\S]*?<\/\1>/gi)) {
    const x = m[0];
    const link = httpUrlOrNull(tag(x, 'link')) ?? httpUrlOrNull(/<link\b[^>]*href=["']([^"']+)["']/i.exec(x)?.[1] ?? '');
    if (!link) continue;
    // Emojis, Avatare und Zählpixel sind keine Rezeptfotos
    const ok = (u: string) => !/emoji|gravatar|\.svg(\?|$)|pixel|feedburner|1x1|spacer/i.test(u);
    const candidates = [
      ...[...x.matchAll(/<media:(?:content|thumbnail)\b[^>]*url=["']([^"']+)["']/gi)].map((m) => m[1]),
      ...[...x.matchAll(/<enclosure\b[^>]*url=["']([^"']+)["'][^>]*type=["']image/gi)].map((m) => m[1]),
      ...[...decodeEntities(x).matchAll(/<img\b[^>]*src=["']([^"']+)["']/gi)].map((m) => m[1]),
    ];
    const img = candidates.find(ok) ?? null;
    const date = Date.parse(tag(x, 'pubDate') || tag(x, 'published') || tag(x, 'updated') || tag(x, 'dc:date')) || 0;
    items.push({ title: cleanText(tag(x, 'title'), 200) || link, link, image: httpUrlOrNull(img ?? ''), date, feed: title });
  }
  return { title, items };
}

async function fetchText(url: string): Promise<{ text: string; url: string }> {
  const u = assertPublicUrl(url);
  const r = await fetch(u.toString(), { headers: { ...FETCH_HEADERS, accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml, text/html;q=0.8' }, redirect: 'follow', signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new HttpError(422, 'fetch_failed', `Die Seite antwortet mit ${r.status}`);
  return { text: (await r.text()).slice(0, 3_000_000), url: r.url || u.toString() };
}

extraRoutes.get('/recipe-feeds', async (c) => {
  const a = requireScope(c, 'read');
  const { results: feeds } = await c.env.DB.prepare('SELECT id, url, title FROM recipe_feeds WHERE user_id = ? ORDER BY created_at').bind(a.user.id).all<{ id: string; url: string; title: string }>();
  const lists = await Promise.all(feeds.slice(0, 15).map(async (f) => { try { return parseFeed((await fetchText(f.url)).text, f.title).items.slice(0, 15).map((i) => ({ ...i, feed: f.title || i.feed })); } catch { return []; } }));
  const items = lists.flat().sort((x, y) => y.date - x.date).slice(0, 120);
  c.header('cache-control', 'private, max-age=600');
  return c.json({ feeds, items });
});

extraRoutes.post('/recipe-feeds', async (c) => {
  const a = requireScope(c, 'write');
  await rateLimit(c.env, `feed-add:${a.user.id}`, 30, 3600_000);
  const b = await parseBody(c, z.object({ url: z.url({ protocol: /^https?$/ }).max(2000) }));
  let { text, url } = await fetchText(b.url);
  // Webseite statt Feed: verlinkten Feed suchen
  if (!/<(rss|feed|rdf:RDF)\b/i.test(text.slice(0, 5000))) {
    const href = /<link\b[^>]*type=["']application\/(?:rss|atom)\+xml["'][^>]*>/i.exec(text)?.[0].match(/href=["']([^"']+)["']/i)?.[1];
    // nicht verlinkt: übliche Feed-Adressen von WordPress, Ghost, Hugo & Co. probieren
    const candidates = href ? [new URL(decodeEntities(href), url).toString()] : ['/feed/', '/rss', '/feed.xml', '/index.xml', '/atom.xml', '/rss.xml'].map((p) => new URL(p, url).toString());
    let found = false;
    for (const cand of candidates) {
      try { const r = await fetchText(cand); if (/<(rss|feed|rdf:RDF)\b/i.test(r.text.slice(0, 5000))) { ({ text, url } = r); found = true; break; } } catch { /* nächste Adresse */ }
    }
    if (!found) throw new HttpError(422, 'no_feed', 'Auf dieser Seite wurde kein Feed gefunden.');
  }
  const parsed = parseFeed(text);
  if (!parsed.items.length) throw new HttpError(422, 'no_feed', 'Der Feed ist leer oder unlesbar.');
  const count = await c.env.DB.prepare('SELECT COUNT(*) AS n FROM recipe_feeds WHERE user_id = ?').bind(a.user.id).first<{ n: number }>();
  if ((count?.n ?? 0) >= 15) throw new HttpError(400, 'limit', 'Höchstens 15 Feeds');
  const id = randomId();
  await c.env.DB.prepare('INSERT INTO recipe_feeds (id, user_id, url, title, created_at) VALUES (?, ?, ?, ?, ?)').bind(id, a.user.id, url, parsed.title.slice(0, 120), now()).run();
  return c.json({ id, title: parsed.title }, 201);
});

extraRoutes.delete('/recipe-feeds/:id', async (c) => {
  const a = requireScope(c, 'write');
  await c.env.DB.prepare('DELETE FROM recipe_feeds WHERE id = ? AND user_id = ?').bind(c.req.param('id'), a.user.id).run();
  return c.json({ ok: true });
});

// ---------- Kalender-Abo (ICS) für den Essensplan ----------
extraRoutes.post('/mealplan/calendar', async (c) => {
  const a = requireScope(c, 'write');
  const token = randomId(28);
  await c.env.DB.prepare('INSERT INTO calendar_tokens (user_id, token_hash, created_at) VALUES (?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET token_hash = excluded.token_hash, created_at = excluded.created_at').bind(a.user.id, await sha256(token), now()).run();
  return c.json({ url: `${baseUrl(c.req.raw, c.env)}/api/mealplan/calendar.ics?t=${token}` });
});
extraRoutes.delete('/mealplan/calendar', async (c) => {
  const a = requireScope(c, 'write');
  await c.env.DB.prepare('DELETE FROM calendar_tokens WHERE user_id = ?').bind(a.user.id).run();
  return c.json({ ok: true });
});

const icsText = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
const fold = (line: string) => line.match(/.{1,72}/g)!.join('\r\n ');
export async function mealPlanIcs(env: Env, userId: string, base: string): Promise<string> {
  const from = new Date(Date.now() - 14 * 864e5).toISOString().slice(0, 10);
  const to = new Date(Date.now() + 90 * 864e5).toISOString().slice(0, 10);
  const { results } = await env.DB.prepare(
    `SELECT p.id, p.day, p.slot, p.title, p.servings, p.note, p.recipe_id, r.instructions FROM meal_plan p LEFT JOIN recipes r ON r.id = p.recipe_id
     WHERE p.day >= ? AND p.day <= ? AND (p.user_id = ? OR p.cookbook_id IN (SELECT m.cookbook_id FROM cookbook_members m WHERE m.user_id = ? AND (SELECT COUNT(*) FROM cookbook_members x WHERE x.cookbook_id = m.cookbook_id) > 1))`,
  ).bind(from, to, userId, userId).all<any>();
  const slot: Record<string, string> = { breakfast: 'Frühstück', lunch: 'Mittag', dinner: 'Abend', snack: 'Zwischendurch' };
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Kiepe//Essensplan//DE', 'CALSCALE:GREGORIAN', 'X-WR-CALNAME:Essensplan', 'X-PUBLISHED-TTL:PT1H'];
  for (const m of results) {
    const d = m.day.replace(/-/g, '');
    const next = new Date(`${m.day}T12:00:00Z`);
    next.setUTCDate(next.getUTCDate() + 1);
    const prep = m.instructions ? makeAheadStep(String(m.instructions).split('\n')) : null;
    const desc = [`${m.servings} Portionen`, m.note, prep ? `Vorbereiten: ${prep}` : '', m.recipe_id ? `${base}/recipes/${m.recipe_id}` : ''].filter(Boolean).join('\n');
    lines.push('BEGIN:VEVENT', `UID:${m.id}@kiepe`, `DTSTAMP:${stamp}`, `DTSTART;VALUE=DATE:${d}`, `DTEND;VALUE=DATE:${next.toISOString().slice(0, 10).replace(/-/g, '')}`,
      fold(`SUMMARY:${icsText(`${slot[m.slot] ?? ''}: ${m.title}`)}`), fold(`DESCRIPTION:${icsText(desc)}`), ...(m.recipe_id ? [fold(`URL:${base}/recipes/${m.recipe_id}`)] : []), 'END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.join('\r\n') + '\r\n';
}

// ---------- Haushalt: alle Listen und Kochbücher der Mitglieder automatisch gemeinsam ----------
export async function syncHousehold(env: Env, householdId: string) {
  const t = now();
  await env.DB.batch([
    env.DB.prepare(`INSERT OR IGNORE INTO list_members (list_id, user_id, role, joined_at) SELECT l.id, m.user_id, 'editor', ? FROM lists l
      JOIN household_members o ON o.user_id = l.owner_id JOIN household_members m ON m.household_id = o.household_id WHERE o.household_id = ?`).bind(t, householdId),
    env.DB.prepare(`INSERT OR IGNORE INTO cookbook_members (cookbook_id, user_id, role, joined_at) SELECT b.id, m.user_id, 'editor', ? FROM cookbooks b
      JOIN household_members o ON o.user_id = b.owner_id JOIN household_members m ON m.household_id = o.household_id WHERE o.household_id = ?`).bind(t, householdId),
  ]);
}
/** Nach dem Anlegen einer Liste oder eines Kochbuchs: im Haushalt gleich mit allen teilen. */
export async function syncHouseholdOf(env: Env, userId: string) {
  const h = await env.DB.prepare('SELECT household_id FROM household_members WHERE user_id = ?').bind(userId).first<{ household_id: string }>();
  if (h) await syncHousehold(env, h.household_id);
}

extraRoutes.get('/household', async (c) => {
  const a = requireScope(c, 'read');
  const h = await c.env.DB.prepare('SELECT h.* FROM households h JOIN household_members m ON m.household_id = h.id WHERE m.user_id = ?').bind(a.user.id).first<{ id: string; name: string; owner_id: string }>();
  if (!h) return c.json({ household: null });
  const { results } = await c.env.DB.prepare('SELECT u.id, u.name FROM household_members m JOIN users u ON u.id = m.user_id WHERE m.household_id = ? ORDER BY m.joined_at').bind(h.id).all<{ id: string; name: string }>();
  return c.json({ household: { id: h.id, name: h.name, ownerId: h.owner_id, isOwner: h.owner_id === a.user.id, members: results } });
});

extraRoutes.post('/household', async (c) => {
  const a = requireScope(c, 'write');
  const b = await parseBody(c, z.object({ name: z.string().trim().min(1).max(60) }));
  const ex = await c.env.DB.prepare('SELECT 1 FROM household_members WHERE user_id = ?').bind(a.user.id).first();
  if (ex) throw new HttpError(400, 'exists', 'Du bist schon in einem Haushalt');
  const id = randomId();
  await c.env.DB.batch([
    c.env.DB.prepare('INSERT INTO households (id, name, owner_id, created_at) VALUES (?, ?, ?, ?)').bind(id, b.name, a.user.id, now()),
    c.env.DB.prepare('INSERT INTO household_members (household_id, user_id, joined_at) VALUES (?, ?, ?)').bind(id, a.user.id, now()),
  ]);
  return c.json({ id }, 201);
});

extraRoutes.post('/household/invite', async (c) => {
  const a = requireScope(c, 'write');
  await rateLimit(c.env, `household-invite:${a.user.id}`, 20, 3600_000);
  const h = await c.env.DB.prepare('SELECT id FROM households WHERE owner_id = ?').bind(a.user.id).first<{ id: string }>();
  if (!h) throw new HttpError(403, 'forbidden', 'Nur wer den Haushalt angelegt hat, kann einladen');
  const token = randomId(24);
  await c.env.DB.prepare('INSERT INTO household_invites (id, household_id, token_hash, created_by, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?)').bind(randomId(), h.id, await sha256(token), a.user.id, now() + 14 * 864e5, now()).run();
  return c.json({ url: `${baseUrl(c.req.raw, c.env)}/haushalt/${token}` });
});

async function findHouseholdInvite(env: Env, token: string) {
  if (!/^[A-Za-z0-9]{16,40}$/.test(token)) return null;
  const inv = await env.DB.prepare('SELECT i.*, h.name, u.name AS inviter FROM household_invites i JOIN households h ON h.id = i.household_id LEFT JOIN users u ON u.id = i.created_by WHERE i.token_hash = ?').bind(await sha256(token)).first<any>();
  return inv && !inv.revoked && (!inv.expires_at || inv.expires_at > now()) ? inv : null;
}
extraRoutes.get('/household-invites/:token', async (c) => {
  auth(c);
  const inv = await findHouseholdInvite(c.env, c.req.param('token'));
  if (!inv) throw new HttpError(404, 'invalid_invite', 'Diese Einladung ist abgelaufen oder ungültig');
  return c.json({ name: inv.name, inviter: inv.inviter });
});
extraRoutes.post('/household-invites/:token/accept', async (c) => {
  const a = requireScope(c, 'write');
  const inv = await findHouseholdInvite(c.env, c.req.param('token'));
  if (!inv) throw new HttpError(404, 'invalid_invite', 'Diese Einladung ist abgelaufen oder ungültig');
  const ex = await c.env.DB.prepare('SELECT household_id FROM household_members WHERE user_id = ?').bind(a.user.id).first<{ household_id: string }>();
  if (ex && ex.household_id !== inv.household_id) throw new HttpError(400, 'exists', 'Verlasse zuerst deinen bisherigen Haushalt');
  await c.env.DB.prepare('INSERT OR IGNORE INTO household_members (household_id, user_id, joined_at) VALUES (?, ?, ?)').bind(inv.household_id, a.user.id, now()).run();
  await syncHousehold(c.env, inv.household_id);
  return c.json({ ok: true, name: inv.name });
});

extraRoutes.delete('/household/members/:uid', async (c) => {
  const a = requireScope(c, 'write');
  const uid = c.req.param('uid');
  const h = await c.env.DB.prepare('SELECT h.* FROM households h JOIN household_members m ON m.household_id = h.id WHERE m.user_id = ?').bind(a.user.id).first<{ id: string; owner_id: string }>();
  if (!h) throw new HttpError(404, 'not_found', 'Kein Haushalt');
  if (uid !== a.user.id && h.owner_id !== a.user.id) throw new HttpError(403, 'forbidden', 'Nur wer den Haushalt angelegt hat, kann Mitglieder entfernen');
  // Wer geht, verliert den Zugriff auf die Listen/Kochbücher der anderen und umgekehrt
  await c.env.DB.batch([
    c.env.DB.prepare(`DELETE FROM list_members WHERE role != 'owner' AND ((user_id = ? AND list_id IN (SELECT l.id FROM lists l JOIN household_members m ON m.user_id = l.owner_id WHERE m.household_id = ? AND m.user_id != ?))
      OR (user_id IN (SELECT user_id FROM household_members WHERE household_id = ? AND user_id != ?) AND list_id IN (SELECT id FROM lists WHERE owner_id = ?)))`).bind(uid, h.id, uid, h.id, uid, uid),
    c.env.DB.prepare(`DELETE FROM cookbook_members WHERE role != 'owner' AND ((user_id = ? AND cookbook_id IN (SELECT b.id FROM cookbooks b JOIN household_members m ON m.user_id = b.owner_id WHERE m.household_id = ? AND m.user_id != ?))
      OR (user_id IN (SELECT user_id FROM household_members WHERE household_id = ? AND user_id != ?) AND cookbook_id IN (SELECT id FROM cookbooks WHERE owner_id = ?)))`).bind(uid, h.id, uid, h.id, uid, uid),
    c.env.DB.prepare('DELETE FROM household_members WHERE household_id = ? AND user_id = ?').bind(h.id, uid),
  ]);
  // Haushalt ohne Mitglieder oder ohne Besitz auflösen
  if (uid === h.owner_id) await c.env.DB.prepare('DELETE FROM households WHERE id = ?').bind(h.id).run();
  return c.json({ ok: true });
});

export { escapeHtml };
