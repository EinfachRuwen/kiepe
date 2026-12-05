import { Hono } from 'hono';
import { importAny } from '../social';
import { recordError } from '../errors';
import type { Meter } from '../ai';
import { recordUsage } from '../aiusage';
import { z } from 'zod';
import type { AppEnv, Env, SessionUser } from '../env';
import { auth, requireScope } from '../auth';
import { getSetting, getSettings, rateLimit, requireListRole, setSetting } from '../db';
import { inviteBody, sendInvitation } from './invitations';
import { HttpError, b64url, baseUrl, now, randomId, sha256, timingSafeEqual } from '../util';
import { parseBody } from '../validate';
import { bookAudience, emit, mealPayload } from '../extensions';
import { etagMatches, libraryRev, makeEtag } from '../etag';
import pkg from '../../package.json';
import { addItems } from '../lists';
import { loadCatalog } from '../catalog';
import { parseEntry } from '../../shared/parser';
import { makeAheadStep } from '../../shared/recipe/steps';
import { recipeComments, recipePhotos, syncHouseholdOf } from './extras';
import { formatIngredient, parseIngredient } from '../../shared/recipe/ingredient';
import { NUTRITION_KEYS, totalTime, type RecipeData } from '../../shared/recipe/model';
import { matchQuery, score, sortRecipes } from '../../shared/recipe/search';
import { deletePhoto, fetchImage, photoResponse, storePhoto } from '../photos';
import {
  BOOK_COLORS, bookRole, createRecipe, deleteRecipe, ensureCookbooks, folderByName, library, listCookbooks, recipeFor, serializeRecipe, setFolders, updateRecipe, type RecipeRow,
} from '../recipebook';

export const recipeRoutes = new Hono<AppEnv>();

const MAX_RECIPE_IMAGE = 1_200_000;
const lines = (max: number, len: number) => z.array(z.string().max(len)).max(max);
const nutrition = z.object(Object.fromEntries(NUTRITION_KEYS.map((k) => [k, z.string().max(40).optional()]))).partial();
const recipeFields = {
  title: z.string().trim().min(1).max(200),
  description: z.string().max(2000),
  servings: z.number().int().min(1).max(999).nullable(),
  yieldText: z.string().max(60),
  prepMin: z.number().int().min(0).max(20160).nullable(),
  cookMin: z.number().int().min(0).max(20160).nullable(),
  totalMin: z.number().int().min(0).max(43200).nullable(),
  ingredients: lines(300, 1000),
  steps: lines(200, 4000),
  /** alt: Zubereitung als ein Text, eine Zeile pro Schritt */
  instructions: z.string().max(100_000),
  notes: z.string().max(20000),
  nutrition,
  tags: lines(30, 40),
  // nur http(s): z.url() allein ließe auch javascript:-Adressen durch (XSS über den Quellen-Link)
  sourceUrl: z.url({ protocol: /^https?$/ }).max(2000).nullable(),
  sourceName: z.string().max(120),
  author: z.string().max(120),
  imageUrl: z.url({ protocol: /^https?$/ }).max(2000).nullable(),
  rating: z.number().int().min(0).max(5),
  favorite: z.boolean(),
};
const recipeSchema = z.object(recipeFields).partial().extend({ title: recipeFields.title });
type RecipeInput = z.infer<typeof recipeSchema>;

/** API-Eingabe → RecipeData (Schritte aus `steps` oder altem `instructions`). */
export function toData(b: Partial<RecipeInput>): Partial<RecipeData> {
  const { instructions, ...rest } = b;
  const out: Partial<RecipeData> = { ...(rest as Partial<RecipeData>) };
  if (b.steps === undefined && instructions !== undefined) out.steps = instructions.split('\n');
  return out;
}

async function defaultBook(env: Env, userId: string, lang: string, requested?: string | null): Promise<string> {
  if (requested) { await bookRole(env, userId, requested, 'editor'); return requested; }
  return ensureCookbooks(env, userId, lang);
}

// ---------- Bibliothek ----------
/**
 * Die ganze Bibliothek (Rezepte, Ordner, Tag-Farben) ist die teuerste Abfrage der App. Mit ETag und
 * "private, no-cache" fragt der Browser bei jedem Aufruf nach, bekommt aber 304, solange niemand etwas
 * geändert hat (siehe libraryRev). Dann werden keine Rezeptzeilen gelesen.
 */
recipeRoutes.get('/recipes', async (c) => {
  const a = requireScope(c, 'read');
  const etag = await makeEtag('library', await libraryRev(c.env), a.user.id, a.user.lang, pkg.version);
  c.header('cache-control', 'private, no-cache');
  if (etagMatches(c, etag)) return c.body(null, 304, { etag });
  c.header('etag', etag);
  return c.json(await library(c.env, a.user.id, a.user.lang));
});

recipeRoutes.post('/recipes', async (c) => {
  const a = requireScope(c, 'write');
  const b = await parseBody(c, recipeSchema.extend({ cookbookId: z.string().max(40).nullable().optional(), folderIds: z.array(z.string().max(40)).max(50).optional() }));
  const book = await defaultBook(c.env, a.user.id, a.user.lang, b.cookbookId);
  const id = await createRecipe(c.env, a.user.id, book, toData(b));
  if (b.folderIds?.length) await setFolders(c.env, a.user.id, id, b.folderIds);
  const { row } = await recipeFor(c.env, a.user.id, id, 'viewer');
  return c.json({ recipe: serializeRecipe(row, { folderIds: b.folderIds }) }, 201);
});

/** Viele Rezepte auf einmal (Datei-Import). Doppelte (gleiche Quell-ID oder gleicher Titel+Link) werden übersprungen. */
const bulkItem = recipeSchema.extend({
  sourceUid: z.string().max(120).nullable().optional(),
  folders: z.array(z.string().trim().min(1).max(60)).max(20).optional(),
  tagColors: z.record(z.string().max(40), z.string().regex(/^#[0-9a-fA-F]{6}$/)).optional(),
});
recipeRoutes.post('/recipes/bulk', async (c) => {
  const a = requireScope(c, 'write');
  await rateLimit(c.env, `recipe-bulk:${a.user.id}`, 400, 3600_000);
  const b = await parseBody(c, z.object({ cookbookId: z.string().max(40).nullable().optional(), duplicates: z.enum(['skip', 'copy', 'update']).default('skip'), recipes: z.array(bulkItem).min(1).max(25) }));
  const book = await defaultBook(c.env, a.user.id, a.user.lang, b.cookbookId);
  const results: Array<{ index: number; id: string; status: 'created' | 'skipped' | 'updated' }> = [];
  for (const [index, r] of b.recipes.entries()) {
    const dup = r.sourceUid
      ? await c.env.DB.prepare('SELECT id FROM recipes WHERE cookbook_id = ? AND source_uid = ?').bind(book, r.sourceUid).first<{ id: string }>()
      : r.sourceUrl ? await c.env.DB.prepare('SELECT id FROM recipes WHERE cookbook_id = ? AND source_url = ? AND title = ?').bind(book, r.sourceUrl, r.title).first<{ id: string }>() : null;
    if (dup && b.duplicates === 'skip') { results.push({ index, id: dup.id, status: 'skipped' }); continue; }
    if (dup && b.duplicates === 'update') {
      await updateRecipe(c.env, a.user.id, dup.id, toData(r));
      results.push({ index, id: dup.id, status: 'updated' });
      continue;
    }
    const id = await createRecipe(c.env, a.user.id, book, toData(r), { sourceUid: r.sourceUid ?? null });
    const folderIds: string[] = [];
    for (const f of r.folders ?? []) folderIds.push(await folderByName(c.env, book, f));
    if (folderIds.length) await setFolders(c.env, a.user.id, id, folderIds);
    for (const [name, color] of Object.entries(r.tagColors ?? {})) {
      await c.env.DB.prepare('INSERT OR IGNORE INTO recipe_tag_colors (cookbook_id, name, color) VALUES (?, ?, ?)').bind(book, name.slice(0, 40), color).run();
    }
    results.push({ index, id, status: 'created' });
  }
  return c.json({ cookbookId: book, results });
});

/** Rezept von einer Webseite lesen (noch nicht speichern: die App zeigt erst eine Vorschau). */
recipeRoutes.post('/recipes/import', async (c) => {
  const a = requireScope(c, 'write');
  await rateLimit(c.env, `recipe-import:${a.user.id}`, 60, 3600_000);
  const b = await parseBody(c, z.object({ url: z.url({ protocol: /^https?$/ }).max(2000), html: z.string().max(4_000_000).optional(), ai: z.enum(['auto', 'force', 'off']).optional() }));
  const meter: Meter = { neurons: 0 };
  let recipe;
  try { recipe = await importAny(c.env, b.url, meter, { html: b.html, ai: b.ai }); } catch (e) {
    // Fehlgeschlagene Importe für die Fehlerübersicht (Art „import“, Pfad = Host, damit z. B. „Instagram blockiert“ zusammenfällt)
    let host = ''; try { host = new URL(b.url).hostname.replace(/^www\./, ''); } catch { /* ungültig */ }
    await recordError(c.env, { kind: 'import', code: e instanceof HttpError ? e.code : 'import_failed', message: (e as Error)?.message, path: host, userId: a.user.id });
    throw e;
  } finally { await recordUsage(c.env, a.user.id, 'import', meter.neurons, meter.neurons ? 1 : 0); }
  const existing = await c.env.DB.prepare('SELECT r.id FROM recipes r JOIN cookbook_members m ON m.cookbook_id = r.cookbook_id AND m.user_id = ? WHERE r.source_url = ? LIMIT 1').bind(a.user.id, recipe.sourceUrl).first<{ id: string }>();
  return c.json({ recipe, existingId: existing?.id ?? null });
});

/** Bild einer fremden Seite durchreichen, damit die App es verkleinern und als eigenes Bild speichern kann. */
recipeRoutes.get('/recipes/image-proxy', async (c) => {
  const a = requireScope(c, 'read');
  await rateLimit(c.env, `recipe-img-proxy:${a.user.id}`, 1500, 3600_000);
  const url = c.req.query('url') ?? '';
  const img = await fetchImage(url);
  return new Response(img.bytes, { headers: { 'content-type': img.mime, 'cache-control': 'private, max-age=600', 'content-security-policy': "default-src 'none'" } });
});

/**
 * Rezepte suchen, kurz und ohne Zutaten/Schritte: für Auswahllisten in Erweiterungen und Kurzbefehlen.
 * q wie in der App (Titel, Zutaten, Tags, Notizen; "Phrase", -Ausschluss), ohne q die zuletzt geänderten.
 */
recipeRoutes.get('/recipes/search', async (c) => {
  const a = requireScope(c, 'read');
  const q = (c.req.query('q') ?? '').slice(0, 200);
  const limit = Math.max(1, Math.min(Number(c.req.query('limit')) || 30, 200));
  const lib = await library(c.env, a.user.id, a.user.lang);
  let list = lib.recipes.filter((r) => matchQuery(r, q));
  list = q ? [...list].sort((x, y) => score(y, q) - score(x, q)) : sortRecipes(list, 'recent', a.user.lang);
  return c.json({
    total: list.length,
    recipes: list.slice(0, limit).map((r) => ({ id: r.id, title: r.title, cookbookId: r.cookbookId, image: r.image, minutes: totalTime(r), servings: r.servings, tags: r.tags, rating: r.rating, favorite: r.favorite })),
  });
});

recipeRoutes.get('/recipes/:id', async (c) => {
  const a = requireScope(c, 'read');
  const { row, role } = await recipeFor(c.env, a.user.id, c.req.param('id'), 'viewer');
  const [photos, comments, folders, cooks, share, by] = await Promise.all([
    recipePhotos(c.env, row.id),
    recipeComments(c.env, row.id),
    c.env.DB.prepare('SELECT folder_id FROM recipe_folder_items WHERE recipe_id = ?').bind(row.id).all<{ folder_id: string }>(),
    c.env.DB.prepare('SELECT k.id, k.cooked_at, k.servings, k.note, u.name AS user_name FROM recipe_cooks k LEFT JOIN users u ON u.id = k.user_id WHERE k.recipe_id = ? ORDER BY k.cooked_at DESC LIMIT 20').bind(row.id).all<any>(),
    c.env.DB.prepare('SELECT token FROM recipe_shares WHERE recipe_id = ? LIMIT 1').bind(row.id).first<{ token: string }>(),
    c.env.DB.prepare('SELECT name FROM users WHERE id = ?').bind(row.owner_id).first<{ name: string }>(),
  ]);
  return c.json({
    recipe: serializeRecipe(row, { folderIds: folders.results.map((f) => f.folder_id) }),
    role,
    createdByName: by?.name ?? null,
    cooks: cooks.results.map((k) => ({ id: k.id, at: k.cooked_at, servings: k.servings, note: k.note, by: k.user_name })),
    shareUrl: share ? `${baseUrl(c.req.raw, c.env)}/r/${share.token}` : null,
    photos, comments,
  });
});

recipeRoutes.patch('/recipes/:id', async (c) => {
  const a = requireScope(c, 'write');
  const b = await parseBody(c, recipeSchema.partial().extend({ folderIds: z.array(z.string().max(40)).max(50).optional() }));
  const { folderIds, ...rest } = b;
  if (Object.keys(rest).length) await updateRecipe(c.env, a.user.id, c.req.param('id'), toData(rest));
  if (folderIds) await setFolders(c.env, a.user.id, c.req.param('id'), folderIds);
  return c.json({ ok: true });
});

recipeRoutes.delete('/recipes/:id', async (c) => {
  const a = requireScope(c, 'write');
  await deleteRecipe(c.env, a.user.id, c.req.param('id'));
  return c.json({ ok: true });
});

/** Kopie eines Rezepts (mit eigenem Bild) in ein Kochbuch. */
async function copyRecipe(env: Env, userId: string, row: RecipeRow, book: string, title?: string): Promise<string> {
  const data = serializeRecipe(row);
  let imageId: string | null = null;
  if (row.image_id) {
    const p = await env.DB.prepare('SELECT * FROM photos WHERE id = ?').bind(row.image_id).first<any>();
    if (p && !p.r2) { imageId = randomId(20); await env.DB.prepare('INSERT INTO photos (id, user_id, mime, data, r2, created_at) VALUES (?, ?, ?, ?, 0, ?)').bind(imageId, userId, p.mime, p.data, now()).run(); }
    else if (p && p.r2 && env.PHOTOS) {
      const obj = await env.PHOTOS.get(`photos/${row.image_id}`);
      if (obj) imageId = await storePhoto(env, userId, await obj.arrayBuffer(), MAX_RECIPE_IMAGE * 2);
    }
  }
  return createRecipe(env, userId, book, { ...data, title: title ?? data.title, favorite: false, rating: data.rating } as Partial<RecipeData>, { imageId });
}

recipeRoutes.post('/recipes/:id/duplicate', async (c) => {
  const a = requireScope(c, 'write');
  const { row } = await recipeFor(c.env, a.user.id, c.req.param('id'), 'viewer');
  const b = await parseBody(c, z.object({ cookbookId: z.string().max(40).optional(), title: z.string().trim().min(1).max(200).optional() }));
  const id = await copyRecipe(c.env, a.user.id, row, b.cookbookId ?? row.cookbook_id!, b.title);
  return c.json({ id }, 201);
});

// ---------- Kiepe-Link (innerhalb der Instanz) ----------
/** Schlüssel für Kiepe-Links: einmal pro Instanz erzeugt. Wer den Link hat (und hier ein Konto), darf das Rezept übernehmen. */
async function linkKey(env: Env, recipeId: string): Promise<string> {
  let secret = await getSetting(env, 'recipe_link_secret');
  if (!secret) { secret = randomId(32); await setSetting(env, 'recipe_link_secret', secret); }
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`recipe:${recipeId}`)));
  return b64url(sig.slice(0, 16));
}

/** Link zum Weitergeben an andere auf dieser Instanz: öffnet das Rezept oder übernimmt es ins eigene Kochbuch. */
recipeRoutes.get('/recipes/:id/link', async (c) => {
  const a = requireScope(c, 'read');
  const { row } = await recipeFor(c.env, a.user.id, c.req.param('id'), 'viewer');
  return c.json({ url: `${baseUrl(c.req.raw, c.env)}/recipes/${row.id}?k=${await linkKey(c.env, row.id)}` });
});

/**
 * Kiepe-Link öffnen: Rezept schon zugänglich → öffnen. Gleiches Rezept (Titel und Quelle) schon in der eigenen
 * Bibliothek → das öffnen. Sonst als Kopie ins Standard-Kochbuch übernehmen.
 */
recipeRoutes.post('/recipes/:id/open-link', async (c) => {
  const a = requireScope(c, 'write');
  const id = c.req.param('id');
  const b = await parseBody(c, z.object({ k: z.string().max(60) }));
  if (!timingSafeEqual(b.k, await linkKey(c.env, id))) throw new HttpError(404, 'not_found', a.user.lang === 'en' ? 'This link is invalid.' : 'Dieser Link ist ungültig.');
  const mine = await recipeFor(c.env, a.user.id, id, 'viewer').catch(() => null);
  if (mine) return c.json({ id, imported: false });
  const row = await c.env.DB.prepare('SELECT * FROM recipes WHERE id = ?').bind(id).first<RecipeRow>();
  if (!row) throw new HttpError(404, 'not_found', a.user.lang === 'en' ? 'This recipe no longer exists.' : 'Dieses Rezept gibt es nicht mehr.');
  const book = await ensureCookbooks(c.env, a.user.id, a.user.lang);
  const same = await c.env.DB.prepare(
    `SELECT r.id FROM recipes r JOIN cookbook_members m ON m.user_id = ? AND (m.cookbook_id = r.cookbook_id OR m.cookbook_id IN (SELECT cookbook_id FROM recipe_links WHERE recipe_id = r.id))
     WHERE lower(r.title) = lower(?) AND COALESCE(r.source_url, '') = COALESCE(?, '') LIMIT 1`,
  ).bind(a.user.id, row.title, row.source_url ?? null).first<{ id: string }>();
  if (same) return c.json({ id: same.id, imported: false, existing: true });
  await rateLimit(c.env, `recipe-link:${a.user.id}`, 30, 3600_000);
  const copy = await copyRecipe(c.env, a.user.id, row, book);
  const name = (await c.env.DB.prepare('SELECT name FROM cookbooks WHERE id = ?').bind(book).first<{ name: string }>())?.name ?? '';
  return c.json({ id: copy, imported: true, cookbook: name }, 201);
});

recipeRoutes.post('/recipes/:id/move', async (c) => {
  const a = requireScope(c, 'write');
  const b = await parseBody(c, z.object({ cookbookId: z.string().max(40) }));
  const { row } = await recipeFor(c.env, a.user.id, c.req.param('id'), 'editor');
  await bookRole(c.env, a.user.id, b.cookbookId, 'editor');
  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM recipe_folder_items WHERE recipe_id = ?').bind(row.id),
    c.env.DB.prepare('UPDATE recipes SET cookbook_id = ?, updated_at = ? WHERE id = ?').bind(b.cookbookId, now(), row.id),
    c.env.DB.prepare('UPDATE meal_plan SET cookbook_id = ? WHERE recipe_id = ?').bind(b.cookbookId, row.id),
  ]);
  return c.json({ ok: true });
});

/** In welchen weiteren Kochbüchern liegt das Rezept? Ersetzt die Liste (live geteilt, keine Kopie). */
recipeRoutes.get('/recipes/:id/shares', async (c) => {
  const a = requireScope(c, 'read');
  const { row } = await recipeFor(c.env, a.user.id, c.req.param('id'), 'viewer');
  const { results } = await c.env.DB.prepare('SELECT cookbook_id FROM recipe_links WHERE recipe_id = ?').bind(row.id).all<{ cookbook_id: string }>();
  return c.json({ cookbookIds: results.map((r) => r.cookbook_id) });
});
recipeRoutes.put('/recipes/:id/shares', async (c) => {
  const a = requireScope(c, 'write');
  const b = await parseBody(c, z.object({ cookbookIds: z.array(z.string().max(40)).max(30) }));
  const { row } = await recipeFor(c.env, a.user.id, c.req.param('id'), 'editor');
  const { results: current } = await c.env.DB.prepare('SELECT cookbook_id FROM recipe_links WHERE recipe_id = ?').bind(row.id).all<{ cookbook_id: string }>();
  const want = new Set(b.cookbookIds.filter((id) => id !== row.cookbook_id));
  const have = new Set(current.map((r) => r.cookbook_id));
  // hinzufügen und entfernen nur in Kochbüchern, in denen man selbst bearbeiten darf
  for (const id of new Set([...want, ...have])) if (want.has(id) !== have.has(id)) await bookRole(c.env, a.user.id, id, 'editor');
  await c.env.DB.batch([
    ...[...have].filter((id) => !want.has(id)).map((id) => c.env.DB.prepare('DELETE FROM recipe_links WHERE recipe_id = ? AND cookbook_id = ?').bind(row.id, id)),
    ...[...want].filter((id) => !have.has(id)).map((id) => c.env.DB.prepare('INSERT OR IGNORE INTO recipe_links (recipe_id, cookbook_id, added_by, added_at) VALUES (?, ?, ?, ?)').bind(row.id, id, a.user.id, now())),
    c.env.DB.prepare('UPDATE recipes SET updated_at = ? WHERE id = ?').bind(now(), row.id),
  ]);
  return c.json({ cookbookIds: [...want] });
});

/**
 * Rezept mit einer bestimmten Person teilen (Personensuche oder E-Mail): Kiepe nimmt ein eigenes Kochbuch, das man
 * schon mit ihr teilt (oder zu dem sie eingeladen ist), sonst wird „Mit <Name>“ angelegt und sie eingeladen.
 * Das Rezept liegt dort live, keine Kopie.
 */
recipeRoutes.post('/recipes/:id/share-person', async (c) => {
  const a = requireScope(c, 'write');
  const b = await parseBody(c, inviteBody);
  const { row } = await recipeFor(c.env, a.user.id, c.req.param('id'), 'editor');
  let person: { id: string; name: string; email: string } | null = null;
  if (b.userId) {
    if ((await getSettings(c.env)).user_directory !== 'true') throw new HttpError(403, 'directory_off', 'Die Personensuche ist auf dieser Instanz ausgeschaltet');
    person = await c.env.DB.prepare('SELECT id, name, email FROM users WHERE id = ? AND disabled = 0').bind(b.userId).first();
    if (!person) throw new HttpError(404, 'user_not_found', 'Diese Person gibt es nicht (mehr)');
  } else if (b.email) {
    person = await c.env.DB.prepare('SELECT id, name, email FROM users WHERE lower(email) = ? AND disabled = 0').bind(b.email.toLowerCase()).first();
  } else throw new HttpError(400, 'no_person', 'Wähle eine Person oder gib eine E-Mail-Adresse an');
  if (person?.id === a.user.id) throw new HttpError(400, 'self', 'Das Rezept gehört schon dir');
  const email = (person?.email ?? b.email!).toLowerCase();
  // passendes eigenes Kochbuch: Person ist Mitglied oder eingeladen
  let book = person ? await c.env.DB.prepare(
    `SELECT b.id, b.name FROM cookbooks b WHERE b.owner_id = ? AND (EXISTS (SELECT 1 FROM cookbook_members m WHERE m.cookbook_id = b.id AND m.user_id = ?)
       OR EXISTS (SELECT 1 FROM invites i WHERE i.cookbook_id = b.id AND i.invitee_id = ? AND i.revoked = 0 AND i.declined_at IS NULL AND i.uses < i.max_uses))
     ORDER BY (SELECT COUNT(*) FROM cookbook_members m WHERE m.cookbook_id = b.id), b.created_at LIMIT 1`,
  ).bind(a.user.id, person.id, person.id).first<{ id: string; name: string }>() : await c.env.DB.prepare(
    `SELECT b.id, b.name FROM cookbooks b JOIN invites i ON i.cookbook_id = b.id WHERE b.owner_id = ? AND lower(i.email) = ? AND i.revoked = 0 AND i.declined_at IS NULL AND i.uses < i.max_uses LIMIT 1`,
  ).bind(a.user.id, email).first<{ id: string; name: string }>();
  let created = false;
  if (!book) {
    const first = (person?.name ?? email.split('@')[0]).split(/\s+/)[0].slice(0, 40);
    const id = randomId();
    await c.env.DB.batch([
      c.env.DB.prepare('INSERT INTO cookbooks (id, owner_id, name, color, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)').bind(id, a.user.id, `Mit ${first}`, 'beere', now(), now()),
      c.env.DB.prepare("INSERT INTO cookbook_members (cookbook_id, user_id, role, joined_at) VALUES (?, ?, 'owner', ?)").bind(id, a.user.id, now()),
    ]);
    book = { id, name: `Mit ${first}` };
    created = true;
    await syncHouseholdOf(c.env, a.user.id);
  }
  const isIn = person && await c.env.DB.prepare('SELECT 1 FROM cookbook_members WHERE cookbook_id = ? AND user_id = ?').bind(book.id, person.id).first();
  const invite = isIn ? null : await sendInvitation(c, 'cookbook', book.id, { userId: person && b.userId ? person.id : undefined, email: person && b.userId ? undefined : email, role: b.role });
  if (book.id !== row.cookbook_id) {
    await c.env.DB.prepare('INSERT OR IGNORE INTO recipe_links (recipe_id, cookbook_id, added_by, added_at) VALUES (?, ?, ?, ?)').bind(row.id, book.id, a.user.id, now()).run();
  }
  return c.json({ cookbookId: book.id, cookbookName: book.name, created, invited: !!invite, mailed: invite && 'mailed' in invite ? invite.mailed : false, name: person?.name ?? null });
});

// ---------- Bilder ----------
recipeRoutes.get('/recipes/:id/image', async (c) => {
  const a = requireScope(c, 'read');
  const { row } = await recipeFor(c.env, a.user.id, c.req.param('id'), 'viewer');
  if (!row.image_id) throw new HttpError(404, 'not_found', 'Kein Bild');
  return photoResponse(c.env, row.image_id);
});

recipeRoutes.put('/recipes/:id/image', async (c) => {
  const a = requireScope(c, 'write');
  await rateLimit(c.env, `recipe-img:${a.user.id}`, 3000, 3600_000);
  const { row } = await recipeFor(c.env, a.user.id, c.req.param('id'), 'editor');
  const id = await storePhoto(c.env, a.user.id, await c.req.arrayBuffer(), MAX_RECIPE_IMAGE);
  await c.env.DB.prepare('UPDATE recipes SET image_id = ?, updated_at = ? WHERE id = ?').bind(id, now(), row.id).run();
  await deletePhoto(c.env, row.image_id);
  return c.json({ image: `/api/recipes/${row.id}/image?v=${id}` });
});

/** Bild von einer Adresse übernehmen (für KI-Assistenten und Importe ohne Browser). Zu große Bilder bleiben verlinkt. */
recipeRoutes.post('/recipes/:id/image-from-url', async (c) => {
  const a = requireScope(c, 'write');
  const b = await parseBody(c, z.object({ url: z.url({ protocol: /^https?$/ }).max(2000) }));
  return c.json(await adoptImage(c.env, a.user.id, c.req.param('id'), b.url));
});

export async function adoptImage(env: Env, userId: string, recipeId: string, url: string): Promise<{ stored: boolean }> {
  const { row } = await recipeFor(env, userId, recipeId, 'editor');
  try {
    const img = await fetchImage(url, MAX_RECIPE_IMAGE);
    const id = await storePhoto(env, userId, img.bytes, MAX_RECIPE_IMAGE);
    await env.DB.prepare('UPDATE recipes SET image_id = ?, image_url = ?, updated_at = ? WHERE id = ?').bind(id, url, now(), row.id).run();
    await deletePhoto(env, row.image_id);
    return { stored: true };
  } catch {
    await env.DB.prepare('UPDATE recipes SET image_url = ?, updated_at = ? WHERE id = ?').bind(url, now(), row.id).run();
    return { stored: false };
  }
}

recipeRoutes.delete('/recipes/:id/image', async (c) => {
  const a = requireScope(c, 'write');
  const { row } = await recipeFor(c.env, a.user.id, c.req.param('id'), 'editor');
  await c.env.DB.prepare('UPDATE recipes SET image_id = NULL, image_url = NULL, updated_at = ? WHERE id = ?').bind(now(), row.id).run();
  await deletePhoto(c.env, row.image_id);
  return c.json({ ok: true });
});

// ---------- Kochen, Ordner, Tags ----------
recipeRoutes.post('/recipes/:id/cooked', async (c) => {
  const a = requireScope(c, 'write');
  const b = await parseBody(c, z.object({ servings: z.number().int().min(1).max(999).nullable().optional(), note: z.string().max(1000).optional(), rating: z.number().int().min(0).max(5).optional() }));
  const { row } = await recipeFor(c.env, a.user.id, c.req.param('id'), 'viewer');
  const t = now();
  await c.env.DB.batch([
    c.env.DB.prepare('INSERT INTO recipe_cooks (id, recipe_id, user_id, servings, note, cooked_at) VALUES (?, ?, ?, ?, ?, ?)').bind(randomId(), row.id, a.user.id, b.servings ?? null, b.note ?? '', t),
    c.env.DB.prepare(`UPDATE recipes SET cooked_count = cooked_count + 1, last_cooked_at = ?${b.rating ? ', rating = ?' : ''} WHERE id = ?`).bind(...(b.rating ? [t, b.rating, row.id] : [t, row.id])),
  ]);
  return c.json({ ok: true, cookedCount: row.cooked_count + 1 });
});

recipeRoutes.delete('/recipes/:id/cooked/:cookId', async (c) => {
  const a = requireScope(c, 'write');
  const { row } = await recipeFor(c.env, a.user.id, c.req.param('id'), 'editor');
  const r = await c.env.DB.prepare('DELETE FROM recipe_cooks WHERE id = ? AND recipe_id = ?').bind(c.req.param('cookId'), row.id).run();
  if (r.meta.changes) await c.env.DB.prepare('UPDATE recipes SET cooked_count = MAX(0, cooked_count - 1), last_cooked_at = (SELECT MAX(cooked_at) FROM recipe_cooks WHERE recipe_id = ?) WHERE id = ?').bind(row.id, row.id).run();
  return c.json({ ok: true });
});

const ruleSchema = z.object({
  tags: z.array(z.string().max(40)).max(10).optional(),
  anyTags: z.boolean().optional(),
  maxMinutes: z.number().int().min(1).max(10000).optional(),
  minRating: z.number().int().min(1).max(5).optional(),
  favorite: z.boolean().optional(),
  query: z.string().max(100).optional(),
  notCookedDays: z.number().int().min(1).max(3650).optional(),
  neverCooked: z.boolean().optional(),
}).nullable();

recipeRoutes.post('/recipe-folders', async (c) => {
  const a = requireScope(c, 'write');
  const b = await parseBody(c, z.object({ cookbookId: z.string().max(40).optional(), name: z.string().trim().min(1).max(60), rule: ruleSchema.optional() }));
  const book = await defaultBook(c.env, a.user.id, a.user.lang, b.cookbookId);
  const id = await folderByName(c.env, book, b.name);
  if (b.rule) await c.env.DB.prepare('UPDATE recipe_folders SET rule = ? WHERE id = ?').bind(JSON.stringify(b.rule), id).run();
  return c.json({ id }, 201);
});

async function folderFor(env: Env, userId: string, id: string, min: 'viewer' | 'editor') {
  const f = await env.DB.prepare('SELECT * FROM recipe_folders WHERE id = ?').bind(id).first<{ id: string; cookbook_id: string }>();
  if (!f) throw new HttpError(404, 'not_found', 'Ordner nicht gefunden');
  await bookRole(env, userId, f.cookbook_id, min);
  return f;
}

recipeRoutes.patch('/recipe-folders/:id', async (c) => {
  const a = requireScope(c, 'write');
  const b = await parseBody(c, z.object({ name: z.string().trim().min(1).max(60).optional(), rule: ruleSchema.optional(), position: z.number().int().min(0).max(10000).optional() }));
  const f = await folderFor(c.env, a.user.id, c.req.param('id'), 'editor');
  const map: Record<string, unknown> = { name: b.name, rule: b.rule === undefined ? undefined : b.rule ? JSON.stringify(b.rule) : null, position: b.position };
  const keys = Object.keys(map).filter((k) => map[k] !== undefined);
  if (keys.length) await c.env.DB.prepare(`UPDATE recipe_folders SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).bind(...keys.map((k) => map[k]), f.id).run();
  return c.json({ ok: true });
});

recipeRoutes.delete('/recipe-folders/:id', async (c) => {
  const a = requireScope(c, 'write');
  const f = await folderFor(c.env, a.user.id, c.req.param('id'), 'editor');
  await c.env.DB.prepare('DELETE FROM recipe_folders WHERE id = ?').bind(f.id).run();
  return c.json({ ok: true });
});

recipeRoutes.post('/recipe-folders/:id/recipes', async (c) => {
  const a = requireScope(c, 'write');
  const b = await parseBody(c, z.object({ add: z.array(z.string().max(40)).max(500).default([]), remove: z.array(z.string().max(40)).max(500).default([]) }));
  const f = await folderFor(c.env, a.user.id, c.req.param('id'), 'editor');
  const ids = [...b.add, ...b.remove];
  const valid = new Set(ids.length ? (await c.env.DB.prepare(`SELECT id FROM recipes WHERE cookbook_id = ? AND id IN (${ids.map(() => '?').join(',')})`).bind(f.cookbook_id, ...ids).all<{ id: string }>()).results.map((r) => r.id) : []);
  const stmts = [
    ...b.add.filter((id) => valid.has(id)).map((id) => c.env.DB.prepare('INSERT OR IGNORE INTO recipe_folder_items (folder_id, recipe_id, added_at) VALUES (?, ?, ?)').bind(f.id, id, now())),
    ...b.remove.filter((id) => valid.has(id)).map((id) => c.env.DB.prepare('DELETE FROM recipe_folder_items WHERE folder_id = ? AND recipe_id = ?').bind(f.id, id)),
  ];
  if (stmts.length) await c.env.DB.batch(stmts);
  return c.json({ ok: true });
});

recipeRoutes.put('/recipe-tags', async (c) => {
  const a = requireScope(c, 'write');
  const b = await parseBody(c, z.object({ cookbookId: z.string().max(40), name: z.string().trim().min(1).max(40), color: z.string().regex(/^#[0-9a-fA-F]{6}$/).nullable() }));
  await bookRole(c.env, a.user.id, b.cookbookId, 'editor');
  if (b.color) await c.env.DB.prepare('INSERT INTO recipe_tag_colors (cookbook_id, name, color) VALUES (?, ?, ?) ON CONFLICT(cookbook_id, name) DO UPDATE SET color = excluded.color').bind(b.cookbookId, b.name, b.color).run();
  else await c.env.DB.prepare('DELETE FROM recipe_tag_colors WHERE cookbook_id = ? AND name = ?').bind(b.cookbookId, b.name).run();
  return c.json({ ok: true });
});

/** Tag umbenennen oder löschen (to = null) – in allen Rezepten des Kochbuchs. */
recipeRoutes.post('/recipe-tags/rename', async (c) => {
  const a = requireScope(c, 'write');
  const b = await parseBody(c, z.object({ cookbookId: z.string().max(40), from: z.string().trim().min(1).max(40), to: z.string().trim().max(40).nullable() }));
  await bookRole(c.env, a.user.id, b.cookbookId, 'editor');
  const { results } = await c.env.DB.prepare('SELECT id, tags FROM recipes WHERE cookbook_id = ? AND tags LIKE ?').bind(b.cookbookId, `%${b.from.replace(/[%_]/g, '')}%`).all<{ id: string; tags: string }>();
  const stmts = [];
  for (const r of results) {
    const tags: string[] = JSON.parse(r.tags || '[]');
    if (!tags.some((t) => t.toLowerCase() === b.from.toLowerCase())) continue;
    const next = [...new Set(tags.flatMap((t) => (t.toLowerCase() === b.from.toLowerCase() ? (b.to ? [b.to] : []) : [t])))];
    stmts.push(c.env.DB.prepare('UPDATE recipes SET tags = ?, updated_at = ? WHERE id = ?').bind(JSON.stringify(next), now(), r.id));
  }
  stmts.push(b.to
    ? c.env.DB.prepare('UPDATE OR IGNORE recipe_tag_colors SET name = ? WHERE cookbook_id = ? AND name = ?').bind(b.to, b.cookbookId, b.from)
    : c.env.DB.prepare('DELETE FROM recipe_tag_colors WHERE cookbook_id = ? AND name = ?').bind(b.cookbookId, b.from));
  await c.env.DB.batch(stmts);
  return c.json({ changed: stmts.length - 1 });
});

// ---------- Einkaufsliste ----------
/** Zutaten (skaliert) auf eine Liste setzen. `only` sind Zeilennummern der Zutatenliste. */
export async function recipeToList(env: Env, user: SessionUser, recipeId: string, listId: string, servings?: number | null, only?: number[]) {
  const { row } = await recipeFor(env, user.id, recipeId, 'viewer');
  await requireListRole(env, user.id, listId, 'editor');
  const { matcher } = await loadCatalog(env);
  const data = serializeRecipe(row);
  const factor = servings && data.servings ? servings / data.servings : 1;
  const items = data.ingredients
    .map((line, i) => ({ line, i }))
    .filter(({ line, i }) => (!only || only.includes(i)) && !parseIngredient(line).section)
    .map(({ line }) => {
      const ing = parseIngredient(line.replace(/\[\[([^\]]+)\]\]/g, '$1'));
      const f = formatIngredient(ing, { factor, lang: user.lang === 'en' ? 'en' : 'de' });
      const p = parseEntry(f.name, matcher);
      const spec = [f.quantity, p.item ? p.note : undefined].filter(Boolean).join(' · ');
      return { name: p.item ? p.name : f.name, catalogId: p.item?.id ?? null, icon: p.item?.i ?? p.hint?.i ?? null, category: p.item?.c ?? p.hint?.c ?? null, spec: [spec, `für ${row.title}`].filter(Boolean).join(' · ').slice(0, 200) };
    });
  if (!items.length) return [];
  return addItems(env, user, listId, items, 'recipe');
}

recipeRoutes.post('/recipes/:id/to-list', async (c) => {
  const a = requireScope(c, 'write');
  const b = await parseBody(c, z.object({ listId: z.string().max(40), servings: z.number().int().min(1).max(999).nullable().optional(), only: z.array(z.number().int().min(0)).max(300).optional() }));
  const items = await recipeToList(c.env, a.user, c.req.param('id'), b.listId, b.servings, b.only);
  return c.json({ added: items.length });
});

// ---------- Öffentlicher Link ----------
recipeRoutes.post('/recipes/:id/share', async (c) => {
  const a = requireScope(c, 'write');
  const { row } = await recipeFor(c.env, a.user.id, c.req.param('id'), 'editor');
  let share = await c.env.DB.prepare('SELECT token FROM recipe_shares WHERE recipe_id = ?').bind(row.id).first<{ token: string }>();
  if (!share) {
    share = { token: randomId(22) };
    await c.env.DB.prepare('INSERT INTO recipe_shares (token, recipe_id, created_by, created_at) VALUES (?, ?, ?, ?)').bind(share.token, row.id, a.user.id, now()).run();
  }
  return c.json({ url: `${baseUrl(c.req.raw, c.env)}/r/${share.token}` });
});

recipeRoutes.delete('/recipes/:id/share', async (c) => {
  const a = requireScope(c, 'write');
  const { row } = await recipeFor(c.env, a.user.id, c.req.param('id'), 'editor');
  await c.env.DB.prepare('DELETE FROM recipe_shares WHERE recipe_id = ?').bind(row.id).run();
  return c.json({ ok: true });
});

export async function publicRecipe(env: Env, token: string) {
  if (!/^[A-Za-z0-9]{10,40}$/.test(token)) return null;
  const row = await env.DB.prepare('SELECT r.*, u.name AS by_name FROM recipe_shares s JOIN recipes r ON r.id = s.recipe_id LEFT JOIN users u ON u.id = r.owner_id WHERE s.token = ?').bind(token).first<RecipeRow & { by_name: string | null }>();
  if (!row) return null;
  const r = serializeRecipe(row, { imagePath: `/api/public/recipes/${token}/image?v=${row.image_id}` });
  // öffentliche Ansicht: keine internen Kennungen
  return { title: r.title, description: r.description, servings: r.servings, yieldText: r.yieldText, prepMin: r.prepMin, cookMin: r.cookMin, totalMin: r.totalMin, ingredients: r.ingredients, steps: r.steps, notes: r.notes, nutrition: r.nutrition, tags: r.tags, sourceUrl: r.sourceUrl, sourceName: r.sourceName, author: r.author, image: r.image, imageUrl: r.imageUrl, rating: r.rating, favorite: false, sharedBy: row.by_name ? row.by_name.split(' ')[0] : null, imageId: row.image_id };
}

// ---------- Kochbücher ----------
recipeRoutes.get('/cookbooks', async (c) => {
  const a = requireScope(c, 'read');
  await ensureCookbooks(c.env, a.user.id, a.user.lang);
  return c.json({ cookbooks: await listCookbooks(c.env, a.user.id) });
});

recipeRoutes.post('/cookbooks', async (c) => {
  const a = requireScope(c, 'write');
  const b = await parseBody(c, z.object({ name: z.string().trim().min(1).max(60), color: z.enum(BOOK_COLORS as [string, ...string[]]).default('weide') }));
  const count = await c.env.DB.prepare('SELECT COUNT(*) AS n FROM cookbooks WHERE owner_id = ?').bind(a.user.id).first<{ n: number }>();
  if ((count?.n ?? 0) >= 30) throw new HttpError(400, 'limit', 'Höchstens 30 eigene Kochbücher');
  const id = randomId();
  const t = now();
  await c.env.DB.batch([
    c.env.DB.prepare('INSERT INTO cookbooks (id, name, owner_id, color, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)').bind(id, b.name, a.user.id, b.color, t, t),
    c.env.DB.prepare("INSERT INTO cookbook_members (cookbook_id, user_id, role, joined_at) VALUES (?, ?, 'owner', ?)").bind(id, a.user.id, t),
  ]);
  await syncHouseholdOf(c.env, a.user.id);
  return c.json({ id }, 201);
});

recipeRoutes.patch('/cookbooks/:id', async (c) => {
  const a = requireScope(c, 'write');
  const b = await parseBody(c, z.object({ name: z.string().trim().min(1).max(60).optional(), color: z.enum(BOOK_COLORS as [string, ...string[]]).optional() }));
  await bookRole(c.env, a.user.id, c.req.param('id'), 'owner');
  const map: Record<string, unknown> = { name: b.name, color: b.color };
  const keys = Object.keys(map).filter((k) => map[k] !== undefined);
  if (keys.length) await c.env.DB.prepare(`UPDATE cookbooks SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_at = ? WHERE id = ?`).bind(...keys.map((k) => map[k]), now(), c.req.param('id')).run();
  return c.json({ ok: true });
});

recipeRoutes.delete('/cookbooks/:id', async (c) => {
  const a = requireScope(c, 'write');
  const id = c.req.param('id');
  await bookRole(c.env, a.user.id, id, 'owner');
  const others = await c.env.DB.prepare('SELECT COUNT(*) AS n FROM cookbook_members m JOIN cookbooks c ON c.id = m.cookbook_id WHERE m.user_id = ? AND c.id != ?').bind(a.user.id, id).first<{ n: number }>();
  if (!others?.n) throw new HttpError(400, 'last_cookbook', 'Das ist dein einziges Kochbuch. Lege zuerst ein anderes an.');
  const imgs = await c.env.DB.prepare('SELECT image_id FROM recipes WHERE cookbook_id = ? AND image_id IS NOT NULL').bind(id).all<{ image_id: string }>();
  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE meal_plan SET recipe_id = NULL WHERE recipe_id IN (SELECT id FROM recipes WHERE cookbook_id = ?)').bind(id),
    c.env.DB.prepare('DELETE FROM recipes WHERE cookbook_id = ?').bind(id),
    c.env.DB.prepare('DELETE FROM cookbooks WHERE id = ?').bind(id),
  ]);
  for (const i of imgs.results) await deletePhoto(c.env, i.image_id);
  return c.json({ ok: true });
});

recipeRoutes.get('/cookbooks/:id/members', async (c) => {
  const a = requireScope(c, 'read');
  const role = await bookRole(c.env, a.user.id, c.req.param('id'), 'viewer');
  const { results } = await c.env.DB.prepare('SELECT u.id, u.name, u.email, m.role FROM cookbook_members m JOIN users u ON u.id = m.user_id WHERE m.cookbook_id = ? ORDER BY m.joined_at').bind(c.req.param('id')).all<any>();
  const invites = role === 'owner'
    ? (await c.env.DB.prepare('SELECT id, role, expires_at, uses, created_at FROM cookbook_invites WHERE cookbook_id = ? AND revoked = 0 AND (expires_at IS NULL OR expires_at > ?) ORDER BY created_at DESC').bind(c.req.param('id'), now()).all<any>()).results
    : [];
  return c.json({ members: results.map((m) => ({ id: m.id, name: m.name, email: role === 'owner' ? m.email : undefined, role: m.role })), invites: invites.map((i) => ({ id: i.id, role: i.role, expiresAt: i.expires_at, uses: i.uses, createdAt: i.created_at })) });
});

recipeRoutes.patch('/cookbooks/:id/members/:uid', async (c) => {
  const a = requireScope(c, 'write');
  const b = await parseBody(c, z.object({ role: z.enum(['editor', 'viewer']) }));
  await bookRole(c.env, a.user.id, c.req.param('id'), 'owner');
  if (c.req.param('uid') === a.user.id) throw new HttpError(400, 'self', 'Deine eigene Rolle kannst du nicht ändern');
  await c.env.DB.prepare("UPDATE cookbook_members SET role = ? WHERE cookbook_id = ? AND user_id = ? AND role != 'owner'").bind(b.role, c.req.param('id'), c.req.param('uid')).run();
  return c.json({ ok: true });
});

recipeRoutes.delete('/cookbooks/:id/members/:uid', async (c) => {
  const a = requireScope(c, 'write');
  const id = c.req.param('id');
  const uid = c.req.param('uid');
  const role = await bookRole(c.env, a.user.id, id, 'viewer');
  if (uid !== a.user.id && role !== 'owner') throw new HttpError(403, 'forbidden', 'Nur der Besitz kann Mitglieder entfernen');
  if (uid === a.user.id && role === 'owner') throw new HttpError(400, 'owner_leave', 'Gib das Kochbuch erst weiter oder lösche es');
  await c.env.DB.prepare('DELETE FROM cookbook_members WHERE cookbook_id = ? AND user_id = ?').bind(id, uid).run();
  // Rezepte, die die Person angelegt hat, bleiben im Kochbuch
  await c.env.DB.prepare('UPDATE recipes SET owner_id = (SELECT owner_id FROM cookbooks WHERE id = ?) WHERE cookbook_id = ? AND owner_id = ?').bind(id, id, uid).run();
  return c.json({ ok: true });
});

recipeRoutes.post('/cookbooks/:id/invites', async (c) => {
  const a = requireScope(c, 'write');
  const id = c.req.param('id');
  await bookRole(c.env, a.user.id, id, 'owner');
  await rateLimit(c.env, `cookbook-invite:${a.user.id}`, 30, 3600_000);
  const b = await parseBody(c, z.object({ role: z.enum(['editor', 'viewer']).default('editor'), days: z.number().int().min(1).max(365).nullable().default(14) }));
  const token = randomId(24);
  await c.env.DB.prepare('INSERT INTO cookbook_invites (id, cookbook_id, token_hash, role, created_by, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(randomId(), id, await sha256(token), b.role, a.user.id, b.days ? now() + b.days * 864e5 : null, now()).run();
  return c.json({ url: `${baseUrl(c.req.raw, c.env)}/kochbuch/${token}` }, 201);
});

recipeRoutes.delete('/cookbook-invites/:id', async (c) => {
  const a = requireScope(c, 'write');
  const inv = await c.env.DB.prepare('SELECT cookbook_id FROM cookbook_invites WHERE id = ?').bind(c.req.param('id')).first<{ cookbook_id: string }>();
  if (!inv) throw new HttpError(404, 'not_found', 'Einladung nicht gefunden');
  await bookRole(c.env, a.user.id, inv.cookbook_id, 'owner');
  await c.env.DB.prepare('UPDATE cookbook_invites SET revoked = 1 WHERE id = ?').bind(c.req.param('id')).run();
  return c.json({ ok: true });
});

async function findBookInvite(env: Env, token: string) {
  if (!/^[A-Za-z0-9]{16,40}$/.test(token)) return null;
  const inv = await env.DB.prepare('SELECT i.*, c.name AS book_name, u.name AS inviter FROM cookbook_invites i JOIN cookbooks c ON c.id = i.cookbook_id LEFT JOIN users u ON u.id = i.created_by WHERE i.token_hash = ?').bind(await sha256(token)).first<any>();
  if (!inv || inv.revoked || (inv.expires_at && inv.expires_at < now())) return null;
  return inv;
}

recipeRoutes.get('/cookbook-invites/:token', async (c) => {
  auth(c);
  const inv = await findBookInvite(c.env, c.req.param('token'));
  if (!inv) throw new HttpError(404, 'invalid_invite', 'Diese Einladung ist abgelaufen oder ungültig');
  return c.json({ cookbookId: inv.cookbook_id, name: inv.book_name, inviter: inv.inviter, role: inv.role });
});

recipeRoutes.post('/cookbook-invites/:token/accept', async (c) => {
  const a = requireScope(c, 'write');
  const inv = await findBookInvite(c.env, c.req.param('token'));
  if (!inv) throw new HttpError(404, 'invalid_invite', 'Diese Einladung ist abgelaufen oder ungültig');
  await c.env.DB.batch([
    c.env.DB.prepare('INSERT OR IGNORE INTO cookbook_members (cookbook_id, user_id, role, joined_at) VALUES (?, ?, ?, ?)').bind(inv.cookbook_id, a.user.id, inv.role, now()),
    c.env.DB.prepare('UPDATE cookbook_invites SET uses = uses + 1 WHERE id = ?').bind(inv.id),
  ]);
  return c.json({ cookbookId: inv.cookbook_id });
});

// ---------- Essensplan ----------
recipeRoutes.get('/mealplan', async (c) => {
  const a = requireScope(c, 'read');
  const from = c.req.query('from') ?? '0000-00-00';
  const to = c.req.query('to') ?? '9999-99-99';
  // eigene Einträge und Einträge aus gemeinsamen Kochbüchern
  const { results } = await c.env.DB.prepare(
    `SELECT p.*, r.image_id, r.image_url, r.prep_min, r.cook_min, r.total_min, r.instructions, u.name AS user_name FROM meal_plan p
     LEFT JOIN recipes r ON r.id = p.recipe_id LEFT JOIN users u ON u.id = p.user_id
     WHERE p.day >= ? AND p.day <= ? AND (p.user_id = ? OR p.cookbook_id IN (SELECT m.cookbook_id FROM cookbook_members m WHERE m.user_id = ? AND (SELECT COUNT(*) FROM cookbook_members x WHERE x.cookbook_id = m.cookbook_id) > 1))
     ORDER BY p.day, CASE p.slot WHEN 'breakfast' THEN 0 WHEN 'lunch' THEN 1 WHEN 'dinner' THEN 2 ELSE 3 END, p.created_at`,
  ).bind(from, to, a.user.id, a.user.id).all<any>();
  return c.json({
    entries: results.map((m) => ({
      id: m.id, day: m.day, slot: m.slot, recipeId: m.recipe_id, title: m.title, servings: m.servings, note: m.note ?? '', cookbookId: m.cookbook_id,
      image: m.recipe_id && m.image_id ? `/api/recipes/${m.recipe_id}/image?v=${m.image_id}` : m.image_url ?? null,
      minutes: m.total_min ?? ((m.prep_min ?? 0) + (m.cook_min ?? 0) || null), by: m.user_id === a.user.id ? null : m.user_name,
      makeAhead: m.instructions ? makeAheadStep(String(m.instructions).split('\n')) : null,
    })),
  });
});

recipeRoutes.post('/mealplan', async (c) => {
  const a = requireScope(c, 'write');
  const b = await parseBody(c, z.object({ day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), slot: z.enum(['breakfast', 'lunch', 'dinner', 'snack']).default('dinner'), recipeId: z.string().max(40).nullable().optional(), title: z.string().trim().max(200).optional(), servings: z.number().int().min(1).max(999).optional(), note: z.string().max(300).optional() }));
  let title = b.title;
  let servings = b.servings ?? 2;
  let book: string | null = null;
  if (b.recipeId) {
    const { row } = await recipeFor(c.env, a.user.id, b.recipeId, 'viewer');
    title = title || row.title;
    book = row.cookbook_id;
    // ohne Angabe: Portionen des Rezepts statt fest 2
    if (b.servings === undefined && row.servings) servings = row.servings;
  }
  if (!title) throw new HttpError(400, 'validation', 'Titel fehlt');
  const id = randomId();
  await c.env.DB.prepare('INSERT INTO meal_plan (id, user_id, day, slot, recipe_id, title, servings, created_at, cookbook_id, note) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').bind(id, a.user.id, b.day, b.slot, b.recipeId ?? null, title, servings, now(), book, b.note ?? '').run();
  emit(c.env, 'mealplan.created', mealPayload({ id, day: b.day, slot: b.slot, recipe_id: b.recipeId ?? null, title, servings, note: b.note ?? '', cookbook_id: book }), bookAudience(c.env, book, a.user.id));
  return c.json({ id }, 201);
});

async function mealFor(env: Env, userId: string, id: string) {
  const m = await env.DB.prepare('SELECT * FROM meal_plan WHERE id = ?').bind(id).first<any>();
  if (!m) throw new HttpError(404, 'not_found', 'Eintrag nicht gefunden');
  if (m.user_id !== userId) {
    if (!m.cookbook_id) throw new HttpError(404, 'not_found', 'Eintrag nicht gefunden');
    await bookRole(env, userId, m.cookbook_id, 'editor');
  }
  return m;
}

recipeRoutes.patch('/mealplan/:id', async (c) => {
  const a = requireScope(c, 'write');
  const b = await parseBody(c, z.object({ day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), slot: z.enum(['breakfast', 'lunch', 'dinner', 'snack']).optional(), servings: z.number().int().min(1).max(999).optional(), note: z.string().max(300).optional(), title: z.string().trim().min(1).max(200).optional() }));
  const m = await mealFor(c.env, a.user.id, c.req.param('id'));
  const map: Record<string, unknown> = { day: b.day, slot: b.slot, servings: b.servings, note: b.note, title: b.title };
  const keys = Object.keys(map).filter((k) => map[k] !== undefined && map[k] !== m[k]);
  if (keys.length) {
    await c.env.DB.prepare(`UPDATE meal_plan SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).bind(...keys.map((k) => map[k]), m.id).run();
    const after = { ...m, ...Object.fromEntries(keys.map((k) => [k, map[k]])) };
    emit(c.env, 'mealplan.updated', { ...mealPayload(after), before: mealPayload(m), changed: keys }, bookAudience(c.env, m.cookbook_id, m.user_id));
  }
  return c.json({ ok: true });
});

recipeRoutes.delete('/mealplan/:id', async (c) => {
  const a = requireScope(c, 'write');
  const m = await mealFor(c.env, a.user.id, c.req.param('id'));
  await c.env.DB.prepare('DELETE FROM meal_plan WHERE id = ?').bind(m.id).run();
  emit(c.env, 'mealplan.deleted', mealPayload(m), bookAudience(c.env, m.cookbook_id, m.user_id));
  return c.json({ ok: true });
});

recipeRoutes.post('/mealplan/to-list', async (c) => {
  const a = requireScope(c, 'write');
  const b = await parseBody(c, z.object({ listId: z.string().max(40), from: z.string().max(10), to: z.string().max(10), ids: z.array(z.string().max(40)).max(100).optional() }));
  const { results } = await c.env.DB.prepare(
    `SELECT * FROM meal_plan p WHERE p.day >= ? AND p.day <= ? AND p.recipe_id IS NOT NULL AND (p.user_id = ? OR p.cookbook_id IN (SELECT cookbook_id FROM cookbook_members WHERE user_id = ?))`,
  ).bind(b.from, b.to, a.user.id, a.user.id).all<any>();
  let added = 0;
  let meals = 0;
  for (const m of results) {
    if (b.ids && !b.ids.includes(m.id)) continue;
    try { added += (await recipeToList(c.env, a.user, m.recipe_id, b.listId, m.servings)).length; meals++; } catch (e) { if (!(e instanceof HttpError) || e.status !== 404) throw e; }
  }
  return c.json({ added, meals });
});
